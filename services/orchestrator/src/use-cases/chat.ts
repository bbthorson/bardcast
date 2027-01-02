import { campaignPath, chapterPost, FIRST_LAND, LANDS, PATH_POST, TABLE_POST, type Campaign, type Chapter, type ChatNote, type ChatPage, type ChatPost, type Prompt, type TalkNote } from "@bardcast/domain";
import type { CoreServices } from "../ports/index.js";
import { reportFailure } from "./failures.js";
import { pathNow, speaksAs } from "./path.js";
import { repliesFrom } from "./private-questions.js";
import { asks, maySee, type Reader } from "./prompt-answers.js";
import { listSecrets } from "./secrets.js";
import { partyOf, type PartyMember } from "./seats.js";
import { hearTalk, saveTalk, wakeQuietChat, type Heard } from "./talk.js";
import { whereSaid } from "./turns.js";

/**
 * Each recording is looked up, so a page is this many questions and things said on the path, and whatever
 * else happened since the first of them. A question counts double: it brings its answers.
 */
const LOOKED_UP_A_PAGE = 12;
/** One stream has no replies to fetch as well, so it has more of what was said. */
const LOOKED_UP_A_STREAM = 24;
/** Replies shown without opening a thread, and how many a page fetches in all. */
const LATEST_REPLIES = 2;
const REPLIES_A_PAGE = 16;
const REPLIES_A_THREAD = 100;

export class ChatError extends Error {
  constructor(
    readonly code: "not_found",
    message: string,
  ) {
    super(message);
  }
}

const told = (ch: Chapter) => ch.status === "ready" && ch.visibility !== "dm_draft";

const toNote = (player: string, r: { uri: string; createdAt: string; audioUrl?: string | undefined; transcript?: string | undefined }, to?: string): ChatNote => ({
  uri: r.uri,
  player,
  ...(r.audioUrl ? { audioUrl: r.audioUrl } : {}),
  ...(r.transcript ? { transcript: r.transcript } : {}),
  createdAt: r.createdAt,
  ...(to ? { to } : {}),
});

/** A page of the campaign's chat, as this member may see it: the newest, or the one before `before`. */
export async function chatPage(svc: CoreServices, input: { campaignId: string; campaign: Campaign; reader: Reader; before?: string; /** Everything in the order it was said, rather than replies under posts. */ stream?: boolean; /** When each character came in, too. */ arrivals?: boolean }): Promise<ChatPage> {
  const { campaignId, campaign, reader, before, stream = false, arrivals = false } = input;
  const [allPrompts, chapters, places, party, secrets, talk] = await Promise.all([
    svc.store.listPrompts(campaignId),
    svc.store.listChapters(campaignId),
    svc.store.listPlaces(campaignId),
    partyOf(svc, campaignId),
    listSecrets(svc, { campaignId, reader }).catch(async (err: unknown) => {
      await reportFailure(svc, "recording", campaignId, err);
      return [];
    }),
    svc.store.listTalk(campaignId),
  ]);
  const questions = allPrompts.filter((p) => p.antiphonyPromptUri && maySee(p, reader, party));
  const said = stream ? talk : talk.filter((t) => t.under === PATH_POST);
  const byUri = new Map(talk.map((t) => [t.uri, t]));
  const onPath = (under: string) => byUri.get(under)?.under === PATH_POST;
  /** What something said answers, and where a reply to it goes. */
  const inStream = ({ uri, player, under, to, as }: TalkNote): Pick<ChatPost, "thread" | "answering" | "aside"> => {
    const own = under === PATH_POST;
    const key = to ?? (own || under === TABLE_POST ? undefined : under);
    const by = key && (byUri.get(key)?.player ?? (questions.some((q) => q.antiphonyPromptUri === key) ? campaign.dm : undefined));
    // A DM who isn't playing has no character to be out of.
    const asDm = player === campaign.dm && (own || onPath(under));
    return { thread: own ? uri : under, ...(key ? { answering: { key, ...(by ? { player: by } : {}) } } : {}), ...(as || asDm ? {} : { aside: true }) };
  };
  let looked = 0;
  const all = [...questions.map((q) => ({ at: q.createdAt, costs: 2 })), ...said.map((t) => ({ at: t.createdAt, costs: 1 }))].filter(({ at }) => !before || at < before).sort((a, b) => b.at.localeCompare(a.at));
  const page = all.filter(({ costs }) => (looked += costs) <= (stream ? LOOKED_UP_A_STREAM : LOOKED_UP_A_PAGE));
  const older = all.length > page.length ? page.at(-1)!.at : undefined;
  const here = (at: string) => (!older || at >= older) && (!before || at < before);

  const posts: ChatPost[] = (
    await Promise.all(questions.filter((q) => here(q.createdAt)).map((prompt) => questionPosts(svc, { campaignId, dm: campaign.dm, prompt, party, reader })))
  ).flat();
  for (const heard of await hearTalk(svc, campaignId, said.filter((t) => here(t.createdAt)))) {
    const { uri, createdAt, asks: put, under } = heard.note;
    const post: ChatPost = { key: uri, kind: "answer", at: createdAt, note: talkNote(heard, reader.did) };
    if (under === PATH_POST || onPath(under)) post.path = put ? { asks: put } : {};
    posts.push(stream ? { ...post, ...inStream(heard.note) } : { ...post, replies: none() });
  }
  for (const ch of chapters) if (told(ch) && here(ch.createdAt)) posts.push({ key: chapterPost(ch.index), kind: "chapter", chapter: ch.index, at: ch.createdAt, replies: none() });
  for (const place of places) {
    if (!place.openedAt) continue;
    // What there is to do there was asked just before it opened, but you arrive first.
    const asked = new Set(place.moments.map((m) => m.promptUri));
    const at = allPrompts.filter((p) => p.antiphonyPromptUri && asked.has(p.antiphonyPromptUri)).reduce((first, p) => (p.createdAt < first ? p.createdAt : first), place.openedAt);
    if (here(at)) posts.push({ key: `place.${place.index}`, kind: "place", place: place.name, at });
  }
  if (arrivals) {
    for (const { id, player, profile, seat } of party) {
      if (profile && seat && here(seat.createdAt)) posts.push({ key: `arrived.${id}`, kind: "arrival", at: seat.createdAt, arrived: { player, line: LANDS[FIRST_LAND].arrival } });
    }
  }
  for (const s of secrets) {
    const player = party.find((m) => m.id === s.characterId)?.player;
    if (player && here(s.createdAt)) posts.push({ key: s.replyUri, kind: "secret", at: s.createdAt, note: toNote(player, { ...s, uri: s.replyUri }) });
  }
  if (!before && !stream) {
    // Wherever people last said something there, so nobody has to go looking for it.
    const last = talk.filter((t) => t.under === TABLE_POST).at(-1);
    posts.push({ key: TABLE_POST, kind: "table", at: last?.createdAt ?? campaign.createdAt, replies: none() });
  }

  posts.sort((a, b) => a.at.localeCompare(b.at) || Number(b.kind === "place") - Number(a.kind === "place"));
  if (stream) {
    for (const post of posts) {
      // Whoever could reply under it still can. Nothing's under it here, so there's nothing to count.
      if (post.replies) post.thread = post.key;
      delete post.replies;
    }
  } else await addReplies(svc, campaignId, posts, talk, reader.did);
  const path = before ? undefined : pathNow({ places, chapters, party, talk, reader: reader.did, road: campaign.road === true, now: svc.clock() });
  return { posts, ...(older ? { older } : {}), ...(path ? { path } : {}) };
}

/**
 * Whether they've ever said anything here: talked, told a secret, or answered
 * something we've since learned from. One they've only just answered may not
 * count yet, but the app sees those in the questions.
 */
export async function hasSpoken(svc: CoreServices, campaignId: string, member: Pick<PartyMember, "player" | "seat">): Promise<boolean> {
  if (member.seat?.sourceReplies.length) return true;
  const [talk, secrets, whisper] = await Promise.all([svc.store.listTalk(campaignId), svc.store.listKeptAnswers(campaignId), svc.store.getWhisper(campaignId, member.player)]);
  return whisper !== null || secrets.some((k) => k.player === member.player) || talk.some((t) => t.player === member.player);
}

const none = () => ({ count: 0, latest: [] as ChatNote[] });

/** A question, and what each person this reader may hear said to it. */
async function questionPosts(
  svc: CoreServices,
  { campaignId, dm, prompt, party, reader }: { campaignId: string; dm: string; prompt: Prompt; party: PartyMember[]; reader: Reader },
): Promise<ChatPost[]> {
  const uri = prompt.antiphonyPromptUri!;
  const open = prompt.heardBy === "party";
  const replies = open ? { replies: none() } : {};
  const question: ChatPost = { key: uri, kind: "question", at: prompt.createdAt, ...replies };
  const heard = party.filter((m) => asks(prompt, m) && (reader.isDm || open || m.player === reader.did));
  try {
    const said = await repliesFrom(svc, { campaignId, prompt, dm }, heard);
    return [
      question,
      ...said.map((r): ChatPost => ({ key: r.uri, kind: "answer", at: r.createdAt, answers: uri, note: toNote(r.authorDid ?? r.author, r), ...(open ? { replies: none() } : {}) })),
    ];
  } catch (err) {
    await reportFailure(svc, "recording", uri, err);
    return [{ ...question, missing: true }];
  }
}

/** Count each post's replies, and bring the latest few of them to hear without opening it. */
async function addReplies(svc: CoreServices, campaignId: string, posts: ChatPost[], talk: TalkNote[], reader: string): Promise<void> {
  const under = new Map<string, TalkNote[]>();
  for (const t of talk) under.set(t.under, [...(under.get(t.under) ?? []), t]);
  const bring = posts
    .flatMap((p) => (p.replies ? (under.get(p.key) ?? []).slice(-LATEST_REPLIES) : []))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, REPLIES_A_PAGE);
  const notes = await hear(svc, campaignId, bring, reader);
  for (const post of posts) {
    if (!post.replies) continue;
    const latest = notes.filter((n) => under.get(post.key)?.some((t) => t.uri === n.uri));
    const gone = bring.filter((t) => t.under === post.key).length - latest.length;
    post.replies = { count: (under.get(post.key)?.length ?? 0) - gone, latest };
  }
}

/** Replies with their recordings, oldest first. */
async function hear(svc: CoreServices, campaignId: string, talk: TalkNote[], reader: string): Promise<ChatNote[]> {
  return (await hearTalk(svc, campaignId, talk)).map((h) => talkNote(h, reader)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

const talkNote = ({ note, recording }: Heard, reader: string): ChatNote => ({
  ...toNote(note.player, { uri: note.uri, createdAt: note.createdAt, audioUrl: recording?.audioUrl, transcript: recording?.transcript }, note.to),
  ...(note.as && note.player === reader && !note.settled && !note.gone ? { movable: true } : {}),
  ...(note.gone ? { gone: true } : {}),
});

/** Whose post this is, if the whole party can see it: only those can be replied to. `path` if it's the characters talking. Null if it isn't one. */
async function openPost(svc: CoreServices, campaignId: string, campaign: Campaign, key: string): Promise<{ by?: string; path?: true } | null> {
  if (key === TABLE_POST) return {};
  if ((await svc.store.listChapters(campaignId)).some((ch) => told(ch) && chapterPost(ch.index) === key)) return {};
  const question = (await svc.store.listPrompts(campaignId)).find((p) => p.antiphonyPromptUri === key);
  if (question) return question.heardBy === "party" ? { by: campaign.dm } : null;
  const post = (await svc.store.listTalk(campaignId)).find((t) => t.uri === key);
  if (post) return post.under === PATH_POST ? { by: post.player, path: true } : null;
  const said = await whereSaid(svc, key);
  return said?.campaignId === campaignId && said.prompt?.heardBy === "party" && said.member ? { by: said.member.player } : null;
}

const NO_POST = "There's nothing there to reply to any more.";

/** A whole thread, oldest first. */
export async function listTalkUnder(svc: CoreServices, input: { campaignId: string; campaign: Campaign; under: string; reader: string }): Promise<ChatNote[]> {
  const { campaignId, campaign, under, reader } = input;
  if (!(await openPost(svc, campaignId, campaign, under))) throw new ChatError("not_found", NO_POST);
  return hear(svc, campaignId, (await svc.store.listTalk(campaignId)).filter((t) => t.under === under).slice(-REPLIES_A_THREAD), reader);
}

/**
 * Say something under a post. It's yourself talking, and teaches Bardcast
 * nothing, unless it's on the path and `inCharacter`: an installed app from
 * before the path doesn't say so, and tells people it won't count. Returns the
 * recording's uri.
 */
export async function sayUnder(
  svc: CoreServices,
  input: { campaignId: string; campaign: Campaign; did: `did:${string}`; under: string; to?: string; inCharacter?: boolean; audio: Blob },
): Promise<string> {
  const { campaignId, campaign, did, under, to, inCharacter, audio } = input;
  const post = await openPost(svc, campaignId, campaign, under);
  if (!post) throw new ChatError("not_found", NO_POST);
  const follows = to === undefined ? undefined : (await svc.store.listTalk(campaignId)).find((t) => t.uri === to && t.under === under);
  if (to !== undefined && !follows) throw new ChatError("not_found", NO_POST);

  const party = await partyOf(svc, campaignId);
  const me = post.path && inCharacter ? speaksAs(party, did) : undefined;
  const said = await saveTalk(svc, { campaignId, campaign, line: me ? "path" : "table", did, audio, note: { under, ...(to ? { to } : {}), ...(me ? { as: me.id } : {}) } });

  const { uri } = said;
  const answered = follows?.player ?? post.by;
  // It's said, whether or not anyone's phone rings.
  try {
    if (answered && answered !== did) {
      const name = party.find((m) => m.player === did)?.profile?.displayName ?? (did === campaign.dm ? "Your DM" : "Someone");
      await svc.engagement.notify({
        about: "reply",
        // Several under one post are one alert.
        ref: `reply.${under}`,
        campaignTitle: campaign.title,
        title: name,
        url: campaignPath(campaignId, { post: uri }),
        audience: [answered as `did:${string}`],
      });
    }
  } catch (err) {
    await reportFailure(svc, "alerts", uri, err);
  }
  await wakeQuietChat(svc, { campaignId, campaign, said, to: answered });
  return uri;
}

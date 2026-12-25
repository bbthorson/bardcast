import { campaignPath, campaignSpace, chapterPost, TABLE_POST, type Campaign, type Chapter, type ChatNote, type ChatPage, type ChatPost, type Prompt, type TalkNote, type Whisper } from "@bardcast/domain";
import type { CoreServices } from "../ports/index.js";
import { keepInCampaign } from "./campaign-space.js";
import { reportFailure } from "./failures.js";
import { readFromAccount } from "./own-space.js";
import { repliesFrom } from "./private-questions.js";
import { asks, maySee, type Reader } from "./prompt-answers.js";
import { listSecrets } from "./secrets.js";
import { partyOf, type PartyMember } from "./seats.js";
import { whereSaid } from "./turns.js";

/** Each question's answers are looked up, so a page is this many questions and whatever else happened since the first of them. */
const QUESTIONS_A_PAGE = 6;
/** Replies shown without opening a thread, and how many a page fetches in all. */
const LATEST_REPLIES = 2;
const REPLIES_A_PAGE = 16;
const REPLIES_A_THREAD = 100;
/** Whose line `getWhisper` keeps the table's under: no player's DID. */
const TABLE_LINE = "table";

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
export async function chatPage(svc: CoreServices, input: { campaignId: string; campaign: Campaign; reader: Reader; before?: string }): Promise<ChatPage> {
  const { campaignId, campaign, reader, before } = input;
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
  const questions = allPrompts
    .filter((p) => p.antiphonyPromptUri && maySee(p, reader, party) && (!before || p.createdAt < before))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const page = questions.slice(0, QUESTIONS_A_PAGE);
  const older = questions.length > page.length ? page.at(-1)!.createdAt : undefined;
  const here = (at: string) => (!older || at >= older) && (!before || at < before);

  const posts: ChatPost[] = (await Promise.all(page.map((prompt) => questionPosts(svc, { campaignId, dm: campaign.dm, prompt, party, reader })))).flat();
  for (const ch of chapters) if (told(ch) && here(ch.createdAt)) posts.push({ key: chapterPost(ch.index), kind: "chapter", chapter: ch.index, at: ch.createdAt, replies: none() });
  for (const place of places) {
    if (!place.openedAt) continue;
    // What there is to do there was asked just before it opened, but you arrive first.
    const asked = new Set(place.moments.map((m) => m.promptUri));
    const at = allPrompts.filter((p) => p.antiphonyPromptUri && asked.has(p.antiphonyPromptUri)).reduce((first, p) => (p.createdAt < first ? p.createdAt : first), place.openedAt);
    if (here(at)) posts.push({ key: `place.${place.index}`, kind: "place", place: place.name, at });
  }
  for (const s of secrets) {
    const player = party.find((m) => m.id === s.characterId)?.player;
    if (player && here(s.createdAt)) posts.push({ key: s.replyUri, kind: "secret", at: s.createdAt, note: toNote(player, { ...s, uri: s.replyUri }) });
  }
  if (!before) {
    // Wherever people last said something there, so nobody has to go looking for it.
    const last = talk.filter((t) => t.under === TABLE_POST).at(-1);
    posts.push({ key: TABLE_POST, kind: "table", at: last?.createdAt ?? campaign.createdAt, replies: none() });
  }

  posts.sort((a, b) => a.at.localeCompare(b.at) || Number(b.kind === "place") - Number(a.kind === "place"));
  await addReplies(svc, campaignId, posts, talk);
  return { posts, ...(older ? { older } : {}) };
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
async function addReplies(svc: CoreServices, campaignId: string, posts: ChatPost[], talk: TalkNote[]): Promise<void> {
  const under = new Map<string, TalkNote[]>();
  for (const t of talk) under.set(t.under, [...(under.get(t.under) ?? []), t]);
  const bring = posts
    .flatMap((p) => (p.replies ? (under.get(p.key) ?? []).slice(-LATEST_REPLIES) : []))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, REPLIES_A_PAGE);
  const notes = await hear(svc, campaignId, bring);
  for (const post of posts) {
    if (!post.replies) continue;
    const latest = notes.filter((n) => under.get(post.key)?.some((t) => t.uri === n.uri));
    const gone = bring.filter((t) => t.under === post.key).length - latest.length;
    post.replies = { count: (under.get(post.key)?.length ?? 0) - gone, latest };
  }
}

/** Replies with their recordings, oldest first. One its player has deleted is gone from here too. */
async function hear(svc: CoreServices, campaignId: string, talk: TalkNote[]): Promise<ChatNote[]> {
  if (talk.length === 0) return [];
  const line = talk.some((t) => !t.kept) ? await svc.store.getWhisper(campaignId, TABLE_LINE) : null;
  const elsewhere = line
    ? await svc.antiphony.listReplies(line.promptUri).catch(async (err: unknown) => {
        await reportFailure(svc, "recording", line.promptUri, err);
        return [];
      })
    : [];
  const notes = await Promise.all(
    talk.map(async (t): Promise<ChatNote[]> => {
      try {
        const has = t.kept ? await readFromAccount(svc, t.uri) : elsewhere?.find((r) => r.uri === t.uri);
        if (has) return [toNote(t.player, { uri: t.uri, createdAt: t.createdAt, audioUrl: has.audioUrl, transcript: has.transcript }, t.to)];
        // Antiphony can be a moment behind on one it has just been given. In an account, it's really gone.
        if (!t.kept) return [toNote(t.player, t, t.to)];
        await Promise.all([svc.store.deleteTalk(t.uri), svc.store.deleteKeptAnswer(t.uri)]);
        return [];
      } catch (err) {
        // Still somebody's turn in the conversation, even if it can't be played just now.
        await reportFailure(svc, "recording", t.uri, err);
        return [toNote(t.player, t, t.to)];
      }
    }),
  );
  return notes.flat().sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Whose post this is, if the whole party can see it: only those can be replied to. Null if it isn't one. */
async function openPost(svc: CoreServices, campaignId: string, campaign: Campaign, key: string): Promise<{ by?: string } | null> {
  if (key === TABLE_POST) return {};
  if ((await svc.store.listChapters(campaignId)).some((ch) => told(ch) && chapterPost(ch.index) === key)) return {};
  const question = (await svc.store.listPrompts(campaignId)).find((p) => p.antiphonyPromptUri === key);
  if (question) return question.heardBy === "party" ? { by: campaign.dm } : null;
  const said = await whereSaid(svc, key);
  return said?.campaignId === campaignId && said.prompt?.heardBy === "party" && said.member ? { by: said.member.player } : null;
}

const NO_POST = "There's nothing there to reply to any more.";

/** A whole thread, oldest first. */
export async function listTalkUnder(svc: CoreServices, input: { campaignId: string; campaign: Campaign; under: string }): Promise<ChatNote[]> {
  const { campaignId, campaign, under } = input;
  if (!(await openPost(svc, campaignId, campaign, under))) throw new ChatError("not_found", NO_POST);
  return hear(svc, campaignId, (await svc.store.listTalk(campaignId)).filter((t) => t.under === under).slice(-REPLIES_A_THREAD));
}

/** Say something under a post, as yourself. It teaches Bardcast nothing. Returns the recording's uri. */
export async function sayUnder(
  svc: CoreServices,
  input: { campaignId: string; campaign: Campaign; did: `did:${string}`; under: string; to?: string; audio: Blob },
): Promise<string> {
  const { campaignId, campaign, did, under, to, audio } = input;
  const post = await openPost(svc, campaignId, campaign, under);
  if (!post) throw new ChatError("not_found", NO_POST);
  const follows = to === undefined ? undefined : (await svc.store.listTalk(campaignId)).find((t) => t.uri === to && t.under === under);
  if (to !== undefined && !follows) throw new ChatError("not_found", NO_POST);

  const line = await tableLine(svc, campaignId);
  const kept = await keepInCampaign(svc, { campaignId, campaign, heardBy: "party", did, audio, title: "Table talk", promptUri: line.promptUri });
  const uri =
    kept ??
    (await svc.antiphony.createReply({ promptUri: line.promptUri, promptCid: line.promptCid, space: campaignSpace(campaignId), audioBlob: audio, actingDid: did, spaceAuthor: "actor" }));
  await svc.store.putTalk(campaignId, { uri, player: did, under, ...(to ? { to } : {}), kept: kept !== undefined, createdAt: svc.clock().toISOString() });

  // It's said, whether or not anyone's phone rings.
  try {
    const answered = follows?.player ?? post.by;
    if (answered && answered !== did) {
      const name = (await partyOf(svc, campaignId)).find((m) => m.player === did)?.profile?.displayName ?? (did === campaign.dm ? "Your DM" : "Someone");
      await svc.engagement.notify({
        about: "reply",
        // Several under one post are one alert.
        ref: `reply.${under}`,
        campaignTitle: campaign.title,
        title: name,
        url: campaignPath(campaignId, { post: under }),
        audience: [answered as `did:${string}`],
      });
    }
  } catch (err) {
    await reportFailure(svc, "alerts", uri, err);
  }
  return uri;
}

/**
 * Antiphony requires every recording to answer a prompt, so whatever is said
 * under a post answers this standing one, whichever post it is. Were it the
 * question itself, a joke would count as having answered it.
 */
async function tableLine(svc: CoreServices, campaignId: string): Promise<Whisper> {
  const existing = await svc.store.getWhisper(campaignId, TABLE_LINE);
  if (existing) return existing;
  const campaign = await svc.store.getCampaign(campaignId);
  const prompt = await svc.antiphony.createPrompt({
    title: "At the table",
    actingDid: campaign!.dm as `did:${string}`,
    space: campaignSpace(campaignId),
    // Bardcast asks this one, not the DM.
    spaceAuthor: "authority",
  });
  return svc.store.claimWhisper(campaignId, TABLE_LINE, { promptUri: prompt.uri, promptCid: prompt.cid, createdAt: svc.clock().toISOString() });
}

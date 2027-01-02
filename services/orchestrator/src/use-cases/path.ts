import {
  campaignPath,
  FIRST_LAND,
  isOnPath,
  PATH_POST,
  PATH_QUIET_MS,
  pathStarter,
  ROAD_QUIET_MS,
  TABLE_POST,
  type Campaign,
  type Chapter,
  type ChatPage,
  type Place,
  type TalkNote,
} from "@bardcast/domain";
import type { CoreServices, RoundPromptInput } from "../ports/index.js";
import { reportFailure } from "./failures.js";
import { foldReplies } from "./ingest-replies.js";
import { partyOf, type PartyMember } from "./seats.js";
import { hearTalk, saveTalk, wakeQuietChat } from "./talk.js";

/**
 * The path (docs/play.md): whenever no place is open, the characters talk. It
 * counts, as an answer does, but nobody has to and nobody's waited for.
 *
 * What's learned can't be cleanly unlearned, so nothing is until the stretch
 * ends: a place opens, a chapter is written, or on a group's road, as `road.ts` says. Until then whoever said it can
 * say "That was me", and it goes to the table.
 */

/** Recordings read at once: each is one lookup. */
const AT_ONCE = 40;

export class PathError extends Error {
  constructor(
    readonly code: "not_found" | "conflict",
    message: string,
  ) {
    super(message);
  }
}

/** Said as a character: only by a player who's brought one. */
export const speaksAs = (party: PartyMember[], did: string): PartyMember | undefined => party.find((m) => m.player === did && m.profile);

/** A post of its own on the path, or somebody's reply to one as their character. */
export const isPathTalk = (t: TalkNote) => t.under === PATH_POST || t.as !== undefined;

/** One at a time in a campaign: something taken back mustn't be learned from as it goes. */
const inTurn = <T>(svc: CoreServices, campaignId: string, work: () => Promise<T>): Promise<T> => (svc.live ? svc.live.inTurn(`path:${campaignId}`, work) : work());

/** Say something on the path, to everyone or to one of them. A DM who isn't playing can give them something to talk about. Returns the recording's uri. */
export async function sayOnPath(svc: CoreServices, input: { campaignId: string; campaign: Campaign; did: `did:${string}`; asks?: string; audio: Blob }): Promise<string> {
  const { campaignId, campaign, did, asks, audio } = input;
  const [places, chapters, party] = await Promise.all([svc.store.listPlaces(campaignId), svc.store.listChapters(campaignId), partyOf(svc, campaignId)]);
  if (!isOnPath(places, chapters)) throw new PathError("conflict", "The party's stopped somewhere, so this can't be said on the path. Reply to something, or say it at the table.");
  const me = speaksAs(party, did);
  if (!me && did !== campaign.dm) throw new PathError("conflict", "Bring a character first: on the path, it's them talking.");
  if (asks !== undefined && (asks === did || !speaksAs(party, asks))) throw new PathError("not_found", "They're not in this campaign.");

  const said = await saveTalk(svc, { campaignId, campaign, line: "path", did, audio, note: { under: PATH_POST, ...(me ? { as: me.id } : {}), ...(asks ? { asks } : {}) } });
  const { uri } = said;
  if (asks) {
    // It's said, whether or not their phone rings.
    try {
      await svc.engagement.notify({
        about: "asked",
        ref: `asked.${uri}`,
        campaignTitle: campaign.title,
        title: me?.profile?.displayName ?? "Your DM",
        url: campaignPath(campaignId, { post: uri }),
        audience: [asks as `did:${string}`],
      });
    } catch (err) {
      await reportFailure(svc, "alerts", uri, err);
    }
  }
  await wakeQuietChat(svc, { campaignId, campaign, said, to: asks });
  return uri;
}

/** "That was me": what they said on the path was themselves talking, so it goes to the table and stops counting. A post takes its replies too. */
export function moveToTable(svc: CoreServices, input: { campaignId: string; did: string; uri: string }): Promise<void> {
  const { campaignId, did, uri } = input;
  return inTurn(svc, campaignId, async () => {
    const talk = await svc.store.listTalk(campaignId);
    const said = talk.find((t) => t.uri === uri && t.player === did && t.as);
    if (!said) throw new PathError("not_found", "That isn't there any more.");
    if (said.settled) throw new PathError("conflict", "Everyone's moved on since you said that, so it can't be taken back now.");
    const move = async ({ as: _, asks: __, to: ___, ...note }: TalkNote, to?: string) => svc.store.putTalk(campaignId, { ...note, under: TABLE_POST, ...(to ? { to } : {}) });
    await move(said);
    // What followed the post itself now says so.
    if (said.under === PATH_POST) for (const t of talk) if (t.under === uri) await move(t, t.to ?? uri);
  });
}

/** The stretch is over: what's been said on the path counts from here on. */
export function settlePath(svc: CoreServices, campaignId: string): Promise<void> {
  return inTurn(svc, campaignId, async () => {
    const settled = svc.clock().toISOString();
    for (const t of await svc.store.listTalk(campaignId)) if (isPathTalk(t) && !t.settled) await svc.store.putTalk(campaignId, { ...t, settled });
  });
}

/**
 * Learn who the characters are from what they said on the path, once its
 * stretch is over. One without its words yet is left for when they come.
 */
export async function learnFromPath(svc: CoreServices, campaignId: string): Promise<void> {
  const due = (await svc.store.listTalk(campaignId)).filter((t) => t.as && t.settled && !t.learned && !t.gone).slice(-AT_ONCE);
  const heard = await hearTalk(svc, campaignId, due);
  for (const as of new Set(due.map((t) => t.as!))) {
    const theirs = heard.flatMap(({ note, recording }) => (note.as === as && recording ? [{ note, recording }] : []));
    if (theirs.length === 0) continue;
    try {
      await foldReplies(
        svc,
        { campaignId, characterId: as, intent: "story" },
        theirs.map(({ note, recording }) => ({ ...recording, uri: note.uri, author: note.player, authorDid: note.player, createdAt: note.createdAt })),
      );
      for (const { note, recording } of theirs) if (recording.transcript) await svc.store.putTalk(campaignId, { ...note, learned: true });
    } catch (err) {
      await reportFailure(svc, "reading", as, err);
    }
  }
}

/** What the party said on the path since the last chapter, for the next one: a round for each post, with its replies. */
export async function pathRounds(
  svc: CoreServices,
  input: { campaignId: string; characters: Array<{ id: string; profile: { displayName: string } }>; prior: Pick<Chapter, "sourcePrompts">[] },
): Promise<{ rounds: RoundPromptInput[]; sources: string[] }> {
  const { campaignId, characters, prior } = input;
  const used = new Set(prior.flatMap((ch) => ch.sourcePrompts ?? []));
  const fresh = (await svc.store.listTalk(campaignId)).filter((t) => isPathTalk(t) && t.settled && !t.gone && !used.has(t.uri));
  const nameOf = (id: string | undefined) => characters.find((c) => c.id === id)?.profile.displayName;
  const party = await partyOf(svc, campaignId);

  const rounds = new Map<string, RoundPromptInput>();
  for (const { note, recording } of await hearTalk(svc, campaignId, fresh.slice(-AT_ONCE))) {
    const transcript = recording?.transcript?.trim();
    if (!transcript) continue;
    const post = note.under === PATH_POST ? note.uri : note.under;
    const askedOf = nameOf(party.find((m) => m.player === note.asks)?.id);
    const round = rounds.get(post) ?? { title: "On the path", intent: "story", antiphonyPromptUri: post, path: {}, replies: [] };
    rounds.set(post, round);
    if (note.under === PATH_POST && askedOf) round.path = { ...round.path, askedOf };
    const characterName = nameOf(note.as);
    if (note.as && characterName) round.replies.push({ characterId: note.as, characterName, transcript, replyUri: note.uri, createdAt: note.createdAt });
    else if (note.under === PATH_POST && !note.as) round.path = { ...round.path, dmSaid: transcript };
  }
  return { rounds: [...rounds.values()], sources: fresh.map((t) => t.uri) };
}

/** Whether the party's on the path, for the chat, with something to talk about if it's gone quiet. */
export function pathNow(input: { places: Place[]; chapters: Chapter[]; party: PartyMember[]; talk: TalkNote[]; reader: string; /** Nobody's asking them anything there. */ road: boolean; now: Date }): ChatPage["path"] {
  const { places, chapters, party, talk, reader, road, now } = input;
  if (!isOnPath(places, chapters)) return undefined;
  const stretch = talk.filter((t) => isPathTalk(t) && !t.settled);
  const last = stretch.at(-1);
  if (last && now.getTime() - Date.parse(last.createdAt) < (road ? ROAD_QUIET_MS : PATH_QUIET_MS)) return {};
  // Nobody stands out when nobody has spoken.
  const quiet = stretch.length > 0 ? party.find((m) => m.profile && m.player !== reader && !stretch.some((t) => t.player === m.player)) : undefined;
  const line = pathStarter(FIRST_LAND, { name: quiet?.profile?.displayName, place: places.filter((p) => p.openedAt).at(-1)?.name, turn: talk.length });
  return { starter: { line, ...(quiet ? { asks: quiet.player } : {}) } };
}

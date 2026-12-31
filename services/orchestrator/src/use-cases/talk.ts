import { campaignPath, campaignSpace, CHAT_QUIET_MS, PATH_POST, type Campaign, type StrongRef, type TalkNote, type Whisper } from "@bardcast/domain";
import type { CoreServices } from "../ports/index.js";
import { keepInCampaign, type Reply } from "./campaign-space.js";
import { reportFailure } from "./failures.js";
import { readFromAccount } from "./own-space.js";
import { partyOf } from "./seats.js";

/**
 * Where what's said in a campaign's chat is kept, unless it's an answer: people
 * talking at the table (chat.ts), and the characters on the path (path.ts).
 *
 * Antiphony requires every recording it holds to answer a prompt, so there's a
 * standing one for each. Were it the question itself, a joke would count as
 * having answered it.
 */
const LINES = { table: "At the table", path: "On the path" } as const;
type Line = keyof typeof LINES;

/** `getWhisper` keeps these beside the players' secret lines, by a name that's no player's DID. */
async function openLine(svc: CoreServices, campaignId: string, campaign: Campaign, line: Line): Promise<Whisper> {
  const existing = await svc.store.getWhisper(campaignId, line);
  if (existing) return existing;
  const prompt = await svc.antiphony.createPrompt({
    title: LINES[line],
    actingDid: campaign.dm as `did:${string}`,
    space: campaignSpace(campaignId),
    // Bardcast asks this one, not the DM.
    spaceAuthor: "authority",
  });
  return svc.store.claimWhisper(campaignId, line, { promptUri: prompt.uri, promptCid: prompt.cid, createdAt: svc.clock().toISOString() });
}

/** Save something said to the whole party, in its speaker's account if it can be, and note where it goes in the chat. */
export async function saveTalk(
  svc: CoreServices,
  input: { campaignId: string; campaign: Campaign; line: Line; did: `did:${string}`; audio: Blob; note: Pick<TalkNote, "under" | "to" | "as" | "asks"> },
): Promise<TalkNote> {
  const { campaignId, campaign, line, did, audio, note } = input;
  const answers = line === "path" ? await postRef(svc, campaignId, note.under) : undefined;
  // In an account, something on the path names what it's really said to. At the table it's only ever the standing line.
  const promptUri = line === "path" ? note.under : (await openLine(svc, campaignId, campaign, line)).promptUri;
  const kept = await keepInCampaign(svc, { campaignId, campaign, heardBy: "party", did, audio, title: line === "path" ? LINES.path : "Table talk", promptUri, ...(answers ? { answers } : {}) });
  const uri = kept ?? (await sayToLine(svc, { campaignId, campaign, line, did, audio }));
  const saved: TalkNote = { ...note, uri, player: did, kept: kept !== undefined, createdAt: svc.clock().toISOString() };
  await svc.store.putTalk(campaignId, saved);
  return saved;
}

async function sayToLine(svc: CoreServices, { campaignId, campaign, line, did, audio }: { campaignId: string; campaign: Campaign; line: Line; did: `did:${string}`; audio: Blob }): Promise<string> {
  const { promptUri, promptCid } = await openLine(svc, campaignId, campaign, line);
  return svc.antiphony.createReply({ promptUri, promptCid, space: campaignSpace(campaignId), audioBlob: audio, actingDid: did, spaceAuthor: "actor" });
}

/** A path post that's in somebody's account, for a reply in another to name. */
async function postRef(svc: CoreServices, campaignId: string, uri: string): Promise<StrongRef | undefined> {
  if (uri === PATH_POST) return undefined;
  const post = (await svc.store.listKeptAnswers(campaignId, PATH_POST)).find((k) => k.uri === uri);
  return post && { uri: post.uri, cid: post.cid };
}

export interface Heard {
  note: TalkNote;
  /** Undefined if it can't be read just now. */
  recording?: Pick<Reply, "audioUrl" | "transcript" | "transcription">;
}

/** Look the recordings up, in the order given. One its player has deleted is gone from here too. */
export async function hearTalk(svc: CoreServices, campaignId: string, notes: TalkNote[]): Promise<Heard[]> {
  const elsewhere = notes.some((t) => !t.kept) ? await atAntiphony(svc, campaignId) : [];
  const heard = await Promise.all(
    notes.map(async (note): Promise<Heard[]> => {
      if (note.gone) return [{ note }];
      try {
        const recording = note.kept ? await readFromAccount(svc, note.uri) : elsewhere.find((r) => r.uri === note.uri);
        if (recording) return [{ note, recording }];
        // Antiphony can be a moment behind on one it has just been given. In an account, it's really gone.
        if (!note.kept) return [{ note }];
        return await letGo(svc, campaignId, note);
      } catch (err) {
        // Still somebody's turn in the conversation, even if it can't be played just now.
        await reportFailure(svc, "recording", note.uri, err);
        return [{ note }];
      }
    }),
  );
  return heard.flat();
}

/** They deleted it, or left the campaign. If people had replied to it, its place is kept, or what they said would go too. */
export async function letGo(svc: CoreServices, campaignId: string, note: TalkNote): Promise<Heard[]> {
  await svc.store.deleteKeptAnswer(note.uri);
  if (!(await svc.store.listTalk(campaignId)).some((t) => t.under === note.uri)) {
    await svc.store.deleteTalk(note.uri);
    return [];
  }
  const gone: TalkNote = { ...note, gone: true };
  await svc.store.putTalk(campaignId, gone);
  return [{ note: gone }];
}

async function atAntiphony(svc: CoreServices, campaignId: string): Promise<Reply[]> {
  const lines = await Promise.all((Object.keys(LINES) as Line[]).map((line) => svc.store.getWhisper(campaignId, line)));
  const replies = await Promise.all(
    lines.map((line) =>
      line
        ? svc.antiphony.listReplies(line.promptUri).catch(async (err: unknown) => {
            await reportFailure(svc, "recording", line.promptUri, err);
            return [];
          })
        : [],
    ),
  );
  return replies.flat();
}

/**
 * The first thing said after a quiet spell tells everybody there's talking to
 * join, once, and never what was said. Whoever it's said to hears that instead.
 */
export async function wakeQuietChat(svc: CoreServices, input: { campaignId: string; campaign: Campaign; said: TalkNote; to: string | undefined }): Promise<void> {
  const { campaignId, campaign, said, to } = input;
  // It's said, whether or not anyone's phone rings.
  try {
    const now = Date.parse(said.createdAt);
    const talk = await svc.store.listTalk(campaignId);
    if (talk.some((t) => t.uri !== said.uri && now - Date.parse(t.createdAt) < CHAT_QUIET_MS)) return;
    const party = await partyOf(svc, campaignId);
    const audience = [...new Set([campaign.dm, ...party.map((m) => m.player)])].filter((did) => did !== said.player && did !== to) as `did:${string}`[];
    if (audience.length === 0) return;
    await svc.engagement.notify({
      about: "chat",
      ref: `chat.${campaignId}`,
      campaignTitle: campaign.title,
      title: party.find((m) => m.player === said.player)?.profile?.displayName ?? (said.player === campaign.dm ? "Your DM" : "Someone"),
      url: campaignPath(campaignId, { post: said.uri }),
      audience,
    });
  } catch (err) {
    await reportFailure(svc, "alerts", said.uri, err);
  }
}

import { campaignSpace, whisperSpace, type Campaign, type Prompt, type SpaceKey, type Whisper } from "@bardcast/domain";
import type { CoreServices } from "../ports/index.js";
import { keepInCampaign, keptReplies, type Reply } from "./campaign-space.js";
import type { PartyMember } from "./seats.js";

/**
 * Where a question and its answers live. An answer is saved in the player's own
 * account when it can be (campaign-space.ts), and otherwise with Antiphony, as
 * below, where every question is. There, a recording has to be in the same
 * space as the prompt it replies to, and nobody may be able to read a space
 * that holds something they weren't told:
 *
 *  - the party hears the answers: the campaign's space;
 *  - the DM asks one player alone: that player's whisper space (`whisperTo`);
 *  - the DM asks several and hears alone: the question is kept in the DM's own
 *    whisper space, and each player answers a copy of it in theirs, made when
 *    they first answer. Everyone still knows it by the one `antiphonyPromptUri`.
 */

/** Asked of several, or of whoever joins: each answers their own copy. */
const isCopied = (prompt: Prompt, dm: string) => prompt.whisperTo === dm;

/** A player's answer to a question, saved. Returns its uri, or null if the question isn't theirs to answer. */
export async function saveAnswer(
  svc: CoreServices,
  input: { campaignId: string; campaign: Campaign; prompt: Prompt; did: `did:${string}`; audio: Blob; text?: string },
): Promise<string | null> {
  const { campaignId, campaign, prompt, did, audio } = input;
  const { antiphonyPromptUri: promptUri, whisperTo } = prompt;
  if (!promptUri || (whisperTo && whisperTo !== did && !isCopied(prompt, campaign.dm))) return null;
  const text = input.text ? { text: input.text } : {};
  const kept = await keepInCampaign(svc, { campaignId, campaign, did, audio, title: prompt.title, promptUri, ...text });
  if (kept) return kept;

  const at = await whereToAnswer(svc, { campaignId, dm: campaign.dm, prompt, did });
  if (!at) return null;
  return svc.antiphony.createReply({
    promptUri: at.uri,
    promptCid: at.cid,
    space: at.space,
    audioBlob: audio,
    actingDid: did,
    // A player's reply is their own record at the table.
    spaceAuthor: "actor",
    ...text,
  });
}

/** At Antiphony: the prompt this player's answer replies to, and its space. Null if the question isn't theirs to answer. */
async function whereToAnswer(
  svc: CoreServices,
  input: { campaignId: string; dm: string; prompt: Prompt; did: `did:${string}` },
): Promise<{ uri: string; cid: string; space: SpaceKey } | null> {
  const { campaignId, dm, prompt, did } = input;
  const { antiphonyPromptUri: uri, antiphonyPromptCid: cid, whisperTo } = prompt;
  if (!uri || !cid) return null;
  if (!whisperTo) return { uri, cid, space: campaignSpace(campaignId) };
  const space = whisperSpace(campaignId, did);
  if (whisperTo === did) return { uri, cid, space };
  if (!isCopied(prompt, dm)) return null;

  const copy = (await svc.store.listQuestionCopies(uri)).get(did) ?? (await makeCopy(svc, { dm: dm as `did:${string}`, prompt, did, uri, space }));
  return { uri: copy.promptUri, cid: copy.promptCid, space };
}

async function makeCopy(svc: CoreServices, input: { dm: `did:${string}`; prompt: Prompt; did: string; uri: string; space: SpaceKey }): Promise<Whisper> {
  const { dm, prompt, did, uri, space } = input;
  const made = await svc.antiphony.createPrompt({
    title: prompt.title,
    ...(prompt.scene !== undefined ? { scene: prompt.scene } : {}),
    // Still the DM's question, and their own record.
    actingDid: dm,
    space,
    spaceAuthor: "actor",
  });
  // Two answers sent at once would each make one: the store keeps one, and both use it.
  return svc.store.claimQuestionCopy(uri, did, { promptUri: made.uri, promptCid: made.cid, createdAt: svc.clock().toISOString() });
}

/** What these players recorded in answer to a question, wherever it's kept. */
export async function repliesFrom(svc: CoreServices, at: AskedIn, members: Array<Pick<PartyMember, "player">>): Promise<Reply[]> {
  const uri = at.prompt.antiphonyPromptUri;
  if (!uri || members.length === 0) return [];
  const [kept, others] = await Promise.all([keptReplies(svc, at.campaignId, uri), repliesAtAntiphony(svc, at, uri, members)]);
  return [...kept.filter((r) => members.some((m) => m.player === by(r))), ...others];
}

/** Who has answered, without looking up what they said. */
export async function whoAnswered(svc: CoreServices, at: AskedIn, members: Array<Pick<PartyMember, "player">>): Promise<Set<string>> {
  const uri = at.prompt.antiphonyPromptUri;
  if (!uri || members.length === 0) return new Set();
  const [kept, others] = await Promise.all([svc.store.listKeptAnswers(at.campaignId, uri), repliesAtAntiphony(svc, at, uri, members)]);
  return new Set([...kept.map((k) => k.player), ...others.map(by)]);
}

/** How many times this player has answered it. */
export async function howOftenAnswered(svc: CoreServices, at: AskedIn, did: string): Promise<number> {
  const uri = at.prompt.antiphonyPromptUri;
  if (!uri) return 0;
  const [kept, others] = await Promise.all([svc.store.listKeptAnswers(at.campaignId, uri), repliesAtAntiphony(svc, at, uri, [{ player: did as `did:${string}` }])]);
  return kept.filter((k) => k.player === did).length + others.length;
}

interface AskedIn {
  campaignId: string;
  prompt: Prompt;
  dm: string;
}

const by = (r: Reply) => r.authorDid ?? r.author;

async function repliesAtAntiphony(svc: CoreServices, { prompt, dm }: AskedIn, uri: string, members: Array<Pick<PartyMember, "player">>): Promise<Reply[]> {
  if (!isCopied(prompt, dm)) {
    const players = new Set<string>(members.map((m) => m.player));
    return (await svc.antiphony.listReplies(uri)).filter((r) => players.has(by(r)));
  }
  const copies = await svc.store.listQuestionCopies(uri);
  const answers = await Promise.all(
    members.map(async ({ player }) => {
      // A DM who plays too answers the original: it's in their own space already.
      const at = player === dm ? uri : copies.get(player)?.promptUri;
      return at ? (await svc.antiphony.listReplies(at)).filter((r) => by(r) === player) : [];
    }),
  );
  return answers.flat();
}

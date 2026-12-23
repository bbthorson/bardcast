import { MAX_MOMENTS, type Prompt, type PromptAnswer, type PromptAnswers, type PromptWithAnswers } from "@bardcast/domain";
import type { AntiphonyReply } from "../ports/antiphony-gateway.js";
import type { CoreServices } from "../ports/index.js";
import { partyOf, type PartyMember } from "./seats.js";
import { repliesFrom } from "./private-questions.js";
import { reportFailure } from "./failures.js";

/** At most this many questions are looked up per read, newest first: a full place, and a few asked outside it. */
const MAX_LOOKUPS = MAX_MOMENTS + 4;
/** Who answered is a nicety: never hold up the questions themselves for longer than this. */
const LOOKUP_TIMEOUT_MS = 3_000;

export const asks = (prompt: Pick<Prompt, "audience">, member: Pick<PartyMember, "id" | "player">) =>
  prompt.audience.length === 0 || prompt.audience.some((uri) => uri === `at://${member.id}` || uri === `at://${member.player}`);

/** A recording as clients read it. Its link is signed and expires: hand it on, never store it. */
export const toAnswer = (characterId: string, r: AntiphonyReply): PromptAnswer => ({
  characterId,
  replyUri: r.uri,
  ...(r.audioUrl ? { audioUrl: r.audioUrl } : {}),
  ...(r.transcript ? { transcript: r.transcript } : {}),
  createdAt: r.createdAt,
});

/** Who is reading: their DID, and whether they run this campaign. */
export interface Reader {
  did: string;
  isDm: boolean;
}

/** A question put to someone else privately is not even mentioned to the rest of the party. */
function maySee(prompt: Prompt, reader: Reader, party: PartyMember[]): boolean {
  return reader.isDm || prompt.heardBy !== "dm" || party.some((m) => m.player === reader.did && asks(prompt, m));
}

/**
 * The recorded answers to one question that this reader may hear: all of them
 * for the DM, and for the party when the DM opened it to the party; otherwise
 * a player hears only their own. Null when there's no such question for them.
 */
export async function listAnswers(svc: CoreServices, input: { campaignId: string; promptUri: string; reader: Reader }): Promise<PromptAnswer[] | null> {
  const { campaignId, promptUri, reader } = input;
  const [campaign, prompts, party] = await Promise.all([svc.store.getCampaign(campaignId), svc.store.listPrompts(campaignId), partyOf(svc, campaignId)]);
  const prompt = prompts.find((p) => p.antiphonyPromptUri === promptUri);
  if (!campaign || !prompt?.antiphonyPromptUri || !maySee(prompt, reader, party)) return null;

  const hearsAll = reader.isDm || prompt.heardBy === "party";
  const heard = party.filter((m) => asks(prompt, m) && (hearsAll || m.player === reader.did));
  const replies = await repliesFrom(svc, prompt, campaign.dm, heard);
  return replies
    .map((r) => toAnswer(heard.find((m) => m.player === (r.authorDid ?? r.author))!.id, r))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/**
 * A campaign's questions, with who has answered the ones still in play: every
 * question asked since the last chapter was told, and each player's newest.
 *
 * Antiphony holds the replies, so it is asked each time rather than keeping a
 * second copy that could disagree. A question whose replies can't be read comes
 * back without `answers`, which means "unknown", never "nobody".
 */
export async function listPromptsWithAnswers(svc: CoreServices, campaignId: string, reader: Reader): Promise<PromptWithAnswers[]> {
  const [campaign, all, chapters, party] = await Promise.all([
    svc.store.getCampaign(campaignId),
    svc.store.listPrompts(campaignId),
    svc.store.listChapters(campaignId),
    partyOf(svc, campaignId),
  ]);
  const prompts = all.filter((p) => maySee(p, reader, party));
  const newestFirst = [...prompts].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const lastTold = chapters.reduce(
    (latest, ch) =>
      ch.status === "ready" && (reader.isDm || ch.visibility !== "dm_draft") && ch.createdAt > latest
        ? ch.createdAt
        : latest,
    "",
  );

  const inPlay = new Set<Prompt>(newestFirst.filter((p) => p.createdAt > lastTold));
  for (const member of party) {
    const newest = newestFirst.find((p) => asks(p, member));
    if (newest) inPlay.add(newest);
  }
  const lookups = newestFirst.filter((p) => inPlay.has(p) && p.antiphonyPromptUri).slice(0, MAX_LOOKUPS);

  const answers = new Map<Prompt, PromptAnswers>();
  await Promise.all(
    lookups.map(async (prompt) => {
      try {
        const asked = party.filter((m) => asks(prompt, m));
        const replies = await withTimeout(repliesFrom(svc, prompt, campaign?.dm ?? "", asked));
        const authors = new Set(replies.map((r) => r.authorDid ?? r.author));
        answers.set(prompt, {
          answered: asked.filter((m) => authors.has(m.player)).map((m) => m.id),
          waiting: asked.filter((m) => !authors.has(m.player)).map((m) => m.id),
        });
      } catch (err) {
        await reportFailure(svc, "recording", String(prompt.antiphonyPromptUri), err);
      }
    }),
  );
  return prompts.map((p) => {
    const a = answers.get(p);
    return a ? { ...p, answers: a } : p;
  });
}

async function withTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timed out")), LOOKUP_TIMEOUT_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

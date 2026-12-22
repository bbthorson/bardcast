import type { Prompt, PromptAnswers, PromptWithAnswers } from "@bardcast/domain";
import type { CoreServices } from "../ports/index.js";
import { partyOf, type PartyMember } from "./seats.js";

/** At most this many questions are looked up per read, newest first. */
const MAX_LOOKUPS = 10;
/** Who answered is a nicety: never hold up the questions themselves for longer than this. */
const LOOKUP_TIMEOUT_MS = 3_000;

const asks = (prompt: Prompt, member: PartyMember) =>
  prompt.audience.length === 0 || prompt.audience.some((uri) => uri === `at://${member.id}` || uri === `at://${member.player}`);

/**
 * A campaign's questions, with who has answered the ones still in play: every
 * question asked since the last chapter was told, and each player's newest.
 *
 * Antiphony holds the replies, so it is asked each time rather than keeping a
 * second copy that could disagree. A question whose replies can't be read comes
 * back without `answers`, which means "unknown", never "nobody".
 */
export async function listPromptsWithAnswers(svc: CoreServices, campaignId: string): Promise<PromptWithAnswers[]> {
  const [prompts, chapters, party] = await Promise.all([
    svc.store.listPrompts(campaignId),
    svc.store.listChapters(campaignId),
    partyOf(svc, campaignId),
  ]);
  const newestFirst = [...prompts].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const lastTold = chapters.reduce((latest, ch) => (ch.status === "ready" && ch.createdAt > latest ? ch.createdAt : latest), "");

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
        const replies = await withTimeout(svc.antiphony.listReplies(prompt.antiphonyPromptUri!));
        const authors = new Set(replies.map((r) => r.authorDid ?? r.author));
        const asked = party.filter((m) => asks(prompt, m));
        answers.set(prompt, {
          answered: asked.filter((m) => authors.has(m.player)).map((m) => m.id),
          waiting: asked.filter((m) => !authors.has(m.player)).map((m) => m.id),
        });
      } catch (err) {
        console.warn(`couldn't read who answered ${prompt.antiphonyPromptUri}:`, err);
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

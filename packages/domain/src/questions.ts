import type { Chapter, HeardBy, Prompt, PromptAnswers, PromptWithAnswers } from "./campaign.js";
import { questionKey } from "./links.js";

/** Whether a prompt asks the player: everyone, or them by DID or by the character they brought. */
export function promptIsFor(prompt: Prompt, did: string, characterId?: string | null): boolean {
  return (
    prompt.audience.length === 0 ||
    prompt.audience.some((uri) => uri.includes(did) || (characterId ? uri === `at://${characterId}` : false))
  );
}

/** Who has answered, counting what this player sent since the page loaded. Undefined when we don't know. */
export function answersOf(prompt: PromptWithAnswers, me: string | null, sent: ReadonlySet<string>): PromptAnswers | undefined {
  const { answers, antiphonyPromptUri } = prompt;
  if (!answers || !me || !antiphonyPromptUri || !sent.has(antiphonyPromptUri) || !answers.waiting.includes(me)) return answers;
  return { answered: [...answers.answered, me], waiting: answers.waiting.filter((id) => id !== me) };
}

/** Whether this character has answered, as far as we know. */
export function isAnswered(prompt: PromptWithAnswers, me: string, sent: ReadonlySet<string>): boolean {
  return Boolean((prompt.antiphonyPromptUri && sent.has(prompt.antiphonyPromptUri)) || prompt.answers?.answered.includes(me));
}

/** A chapter has been told since this was asked, so nobody is waiting on it any more. */
export function toldSince(prompt: Prompt, chapters: readonly Chapter[]): boolean {
  return chapters.some((c) => c.status === "ready" && c.createdAt > prompt.createdAt);
}

/**
 * A player's side of the questions: what still needs their answer, newest
 * first, and the last one they answered if its chapter is still to come.
 *
 * The newest question counts as unanswered when we can't tell, so a failed
 * lookup never hides it. Older ones only count while no chapter has been told since.
 */
export function myQuestions(
  { prompts, chapters }: { prompts: PromptWithAnswers[]; chapters: readonly Chapter[] },
  did: string,
  characterId: string | null,
  sent: ReadonlySet<string>,
): { ask: PromptWithAnswers[]; answered: PromptWithAnswers | null } {
  const me = characterId ?? did;
  const mine = prompts.filter((p) => promptIsFor(p, did, characterId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const done = (p: PromptWithAnswers) => isAnswered(p, me, sent);
  return {
    ask: mine.filter((p, i) => !done(p) && (i === 0 || (p.answers !== undefined && !toldSince(p, chapters)))),
    answered: mine.find((p) => done(p) && !toldSince(p, chapters)) ?? null,
  };
}

/**
 * What still needs a player's answer across all their campaigns: the question a
 * link names first, then the rest of that campaign's, then newest first.
 */
export function waitingAcross<T extends { id: string; character: { id: string }; prompts: PromptWithAnswers[]; chapters: readonly Chapter[] }>(
  tables: readonly T[],
  did: string,
  sent: ReadonlySet<string>,
  link: { campaign?: string | null; question?: string | null } = {},
): { table: T; prompt: PromptWithAnswers }[] {
  const named = (table: T, prompt: PromptWithAnswers) => (link.question && questionKey(prompt) === link.question ? 2 : table.id === link.campaign ? 1 : 0);
  return tables
    .flatMap((table) =>
      myQuestions(table, did, table.character.id, sent)
        .ask.filter((prompt) => prompt.antiphonyPromptUri)
        .map((prompt) => ({ table, prompt })),
    )
    .sort((a, b) => named(b.table, b.prompt) - named(a.table, a.prompt) || b.prompt.createdAt.localeCompare(a.prompt.createdAt));
}

/**
 * A question as any screen shows it: the narrator's on the walk, a DM's in a
 * campaign, whatever asks next. Screens take this and nothing else about where
 * it came from, so a new kind of question needs no new screen.
 */
export interface Asked {
  text: string;
  /** What they find before they're asked. */
  scene?: string | undefined;
  /** Who will hear the answer, said before they record. */
  heardBy?: HeardBy | undefined;
  /** Answers they can tap instead. */
  options?: readonly { value: string; label: string }[] | undefined;
}

export const askedByDm = (prompt: Prompt): Asked => ({ text: prompt.title, scene: prompt.scene, heardBy: prompt.heardBy });

export const HEARD_BY_LINE: Record<HeardBy, string> = {
  party: "Your whole party will be able to hear your answer.",
  dm: "Only your DM will hear your answer.",
};

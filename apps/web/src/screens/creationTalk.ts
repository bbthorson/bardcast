import { firstImpression, followUpShows, isPersonality, optionLabel, type Creation, type CreationAttribute, type CreationQuestion, type FirstImpression, type LessonId } from "@bardcast/domain";

/** What the chat where a character is made shows, worked out from the conversation (CreationChat.tsx). */

/** A trait is one word ("bold"); species, class and background go by their names. */
export function chipLabel(attribute: CreationAttribute, value: string): string {
  return isPersonality(attribute) ? value.replace(/_/g, " ") : optionLabel(attribute, value);
}

/** Which follow-up question `i` is, and the one thing about the chat it shows. Undefined for the first question, the name and a choice. */
export function followUp(asked: readonly Pick<CreationQuestion, "kind">[], i: number): { nth: number; shows: LessonId } | undefined {
  if (asked[i]?.kind !== "ask") return undefined;
  const nth = asked.slice(0, i + 1).filter((t) => t.kind === "ask").length;
  return { nth, shows: followUpShows(nth) };
}

/**
 * The words a follow-up answers, over it as on any reply: the last thing they
 * said that wasn't a name. As in a campaign, left out when it's right above,
 * except on the one that shows what a reply looks like.
 */
export function quotedBy(asked: readonly (Pick<CreationQuestion, "kind"> & { reply?: { transcript?: string | undefined } | undefined })[], i: number): string | undefined {
  const which = followUp(asked, i);
  if (!which) return undefined;
  const said = asked.slice(0, i).filter((t) => t.kind !== "name" && t.reply?.transcript).at(-1);
  return said === asked[i - 1] && which.shows !== "reply" ? undefined : said?.reply?.transcript;
}

/** What was settled between answer `i` and the one after it. */
export function settledAfter({ turns, settled }: Pick<Creation, "turns" | "settled">, i: number): string[] {
  const from = i === 0 ? "" : (turns[i]?.reply?.at ?? "");
  const until = turns[i + 1]?.reply?.at;
  return Object.entries(settled).flatMap(([attribute, s]) => (s.suggested || s.at < from || (until && s.at >= until) ? [] : [chipLabel(attribute as CreationAttribute, s.value)]));
}

/** What the voice made of their first answer. It stays said after they've answered more, when more has been settled too. */
export function impressionOf({ turns, settled }: Pick<Creation, "turns" | "settled">): FirstImpression | null {
  const until = turns[1]?.reply?.at;
  return firstImpression({ turns: turns.slice(0, 1), settled: until ? Object.fromEntries(Object.entries(settled).filter(([, s]) => s.at < until)) : settled });
}

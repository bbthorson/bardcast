/**
 * What somebody picks up about the chat while they use it (docs/onboarding.md,
 * "The questions teach the chat"). One at a time, in a line above the wax, until
 * they've said something with it there. Making a character shows them first, and
 * the chat shows whichever that skipped.
 */
export const LESSONS = {
  /** In a campaign they talk as their character. */
  in_character: {
    making: (name: string) => `From here on you talk as ${name}. In your group's chat, everyone's their character.`,
    chat: (name: string) => `In here you're ${name}. To say something as you, tap “As yourself”.`,
  },
  reply: {
    making: () => "That's an answer to something you said, so your words are on it. In the chat, tap what anyone says to answer them.",
    chat: () => "Tap what somebody said to answer them.",
  },
  your_turn: {
    making: () => "In a campaign, your DM asks you things like this. They wait here as your turn until you're ready.",
    chat: () => "Your DM asked you this. It waits here until you're ready, and you can talk to the others first.",
  },
} as const satisfies Record<string, { making: (name: string) => string; chat: (name: string) => string }>;
export type LessonId = keyof typeof LESSONS;
export const isLesson = (id: string): id is LessonId => Object.hasOwn(LESSONS, id);

/** Each follow-up after the name shows one more thing. The third and later ones are asked the way a DM's question is. */
export const followUpShows = (nth: number): LessonId => (nth <= 1 ? "in_character" : nth === 2 ? "reply" : "your_turn");

/** What to say above the wax in a campaign, if there's anything they haven't had. */
export function lessonInChat({
  learned,
  saying,
  hasCharacter,
  othersSpoke,
}: {
  learned: ReadonlySet<string>;
  /** What the wax does if they talk now. */
  saying: "turn" | "path" | (string & {});
  hasCharacter: boolean;
  /** There's something somebody else said to answer. */
  othersSpoke: boolean;
}): LessonId | null {
  if (!hasCharacter) return null;
  if (saying === "turn") return learned.has("your_turn") ? null : "your_turn";
  if (saying !== "path") return null;
  if (!learned.has("in_character")) return "in_character";
  return othersSpoke && !learned.has("reply") ? "reply" : null;
}

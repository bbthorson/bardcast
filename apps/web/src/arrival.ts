import type { CreationView } from "@bardcast/domain";

/**
 * Where the smoke clears after signing in (docs/arrival.md, "Where you land"). A link
 * someone followed always wins, and is settled before any of this: the sign-in
 * brings them back to that page.
 */
export type Arrival =
  | { to: "creation"; id: string }
  /** Nobody we know: they start the walk to the tavern, and are someone when they get there. */
  | { to: "new-character" }
  /** The Lantern. */
  | { to: "home" };

export function arrivalFor({
  creations,
  hasCharacter,
  hasCampaign,
  answered = false,
}: {
  creations: CreationView[];
  /** A finished character, made here or brought in. */
  hasCharacter: boolean;
  hasCampaign: boolean;
  /** They answered the first question in the mist, and signed in to keep it. */
  answered?: boolean;
}): Arrival {
  const newest = creations.filter((c) => c.creation.status !== "confirmed").sort((a, b) => b.creation.updatedAt.localeCompare(a.creation.updatedAt));
  // The answer goes to someone who hasn't given one, whoever else they already are.
  if (answered) {
    const blank = newest.find((c) => !c.creation.turns.some((t) => t.reply));
    return blank ? { to: "creation", id: blank.id } : { to: "new-character" };
  }
  // The tavern shows what's waiting, and has a corner for a half-made character.
  if (hasCharacter || hasCampaign) return { to: "home" };
  const [unfinished] = newest;
  return unfinished ? { to: "creation", id: unfinished.id } : { to: "new-character" };
}

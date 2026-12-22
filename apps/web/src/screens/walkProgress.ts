import { type Walk } from "@bardcast/app-kit";
import { CREATION_ATTRIBUTES, isPersonality, MIN_PERSONALITY_TRAITS, REQUIRED_ATTRIBUTES, settledPersonality, type Creation } from "@bardcast/domain";
import { planWalk } from "./landing/path.js";

/**
 * Making a character is a walk to the tavern (docs/character-creation.md,
 * "The walk"). These numbers turn a half-made character into a place on the
 * trail: every answer is a few steps, everything it settles is a good stretch,
 * and the door is where there's nothing left to ask.
 */

/** Everything the narrator needs before the door: the name, the required answers, and some personality. */
const NEEDED = 1 + REQUIRED_ATTRIBUTES.length + MIN_PERSONALITY_TRAITS;
/** Trail for each of those, in pixels. */
const STRETCH = 210;

type Progress = Pick<Creation, "status" | "turns" | "settled" | "name">;

/** How far along they are, 0 at the fire to 1 at the door. Only ever goes up, and gets to 1 only when the talking's done. */
export function walked(creation: Progress): number {
  if (creation.status !== "talking") return 1;
  const known =
    (creation.name.confirmed ? 1 : 0) +
    CREATION_ATTRIBUTES.filter((a) => !isPersonality(a) && creation.settled[a]).length +
    Math.min(MIN_PERSONALITY_TRAITS, settledPersonality(creation));
  const answers = creation.turns.filter((t) => t.reply).length;
  // An answer that settles nothing still gets them somewhere, a little less each time.
  return (known + 1 - 0.6 ** answers) / (NEEDED + 1);
}

/** The trail from the fire to the door, with a clearing at the end for the tavern. */
export const TRAIL: Walk = (() => {
  const length = STRETCH * (NEEDED + 1);
  return { ...planWalk(0), stops: [{ from: 0, to: 0, up: length + 60 }], length, end: length };
})();

/** How far there is to go, for someone who can't see the trail. */
export function stillToGo(progress: number): string {
  if (progress === 0) return "The tavern's a walk from here. Answer as you go, and you'll be someone by the time you get there.";
  if (progress < 0.35) return "On the road, with a way to go.";
  if (progress < 0.65) return "About halfway to the tavern.";
  if (progress < 1) return "You can see the lights.";
  return "You're at the door.";
}

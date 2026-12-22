import type { PromptIntent } from "./campaign.js";
import type { PlaceTemplateId } from "./place.js";

/**
 * The moment library: things to do that are written ahead, as plain data.
 *
 * Most moments come from the writer, made for the party in front of it. These
 * are for when it can't be reached, and for drawing out one thing we don't know
 * about someone yet. To add one, add an entry; nothing else has to change.
 */
export interface StockMoment {
  /** What an answer mostly tells us. */
  draws: PromptIntent;
  /** The question: one, answerable out loud, by any character. */
  title: string;
  /** What the player finds first. */
  scene: string;
  /** The places it suits. Absent means anywhere, including asked on its own. */
  places?: readonly PlaceTemplateId[];
}

export const MOMENT_LIBRARY: readonly StockMoment[] = [
  // Who they are.
  { draws: "sheet", title: "Tell me about a scar you carry. Where did it come from?", scene: "Someone notices an old mark on your skin, and asks." },
  { draws: "sheet", title: "What do you always carry that's worth nothing to anyone else, and why haven't you thrown it away?", scene: "Your pack tips over, and the smallest thing in it rolls the furthest." },
  { draws: "sheet", title: "Who taught you the thing you're best at, and what did it cost you?", scene: "Someone watches you work, and asks where you learned that." },
  { draws: "sheet", places: ["tavern"], title: "What do you tell the innkeeper you do for a living, and how much of it is true?", scene: "The innkeeper leans on the bar and looks you over." },
  { draws: "sheet", places: ["camp"], title: "What do you do every night before you sleep, without fail?", scene: "The others are settling down. One of them is watching you." },

  // How they act.
  { draws: "behavior", title: "A stranger offers you a shortcut that means abandoning a wounded ally. What do you do?", scene: "The road forks. One path is fast and cold; the other, slow and loyal." },
  { draws: "behavior", title: "You see someone pocket what isn't theirs, and they see you see it. What do you do?", scene: "Nobody else is looking." },
  { draws: "behavior", title: "Someone you trust has just lied for you. Do you go along with it?", scene: "The question was meant for you. They answered first." },
  { draws: "behavior", places: ["tavern"], title: "The loudest person in the room has started on the quietest. Do you get up?", scene: "The talk around the next table stops." },
  { draws: "behavior", places: ["camp"], title: "Something moves past the firelight on your watch. Do you wake the others, or go and look?", scene: "The fire is low, and everyone else is asleep." },

  // How they sound.
  { draws: "voice", title: "Say your battle cry. Then say the line you'd only whisper to a friend.", scene: "Loud first, then soft." },
  { draws: "voice", title: "Tell the shortest version of the best story you know, the way you'd tell it to a child.", scene: "Small face, wide eyes, well past bedtime." },
  { draws: "voice", title: "Talk your way past a guard who's already decided the answer is no. What do you say?", scene: "The gate is shut, and so is the guard's face." },
  { draws: "voice", places: ["tavern"], title: "Give the toast. Who is it to, and what do you say?", scene: "Somebody has put a cup in your hand, and the room has gone quiet." },
  { draws: "voice", places: ["camp"], title: "Sing, hum or speak something from home. What is it?", scene: "The fire cracks. Someone asks for a song, and looks at you." },

  // What happens.
  { draws: "story", title: "Who did you leave behind to be here, and what was the last thing you said to them?", scene: "A stranger's laugh sounds exactly like theirs." },
  { draws: "story", title: "Someone here has heard a story about you, and it's wrong. What's the true one?", scene: "They tell it well. They even do your voice." },
  { draws: "story", title: "What are you hoping nobody in the party finds out?", scene: "One of them has just asked you a question a little too casually." },
  { draws: "story", places: ["tavern"], title: "Someone has paid for your room, and left no name. Who do you think it was?", scene: "The key is already on the table when you sit down." },
  { draws: "story", places: ["camp"], title: "What about today will you still be thinking about in a year?", scene: "Boots off. The first quiet minute since morning." },
];

/**
 * A moment that draws out `draws`, suited to `place` (or to anywhere, without
 * one). One written for this place comes before one that fits anywhere, and
 * nothing in `asked` comes back until everything that fits has been asked.
 */
export function pickMoment(input: { draws: PromptIntent; place?: PlaceTemplateId; asked: ReadonlySet<string> }): StockMoment {
  const { draws, place, asked } = input;
  const fits = MOMENT_LIBRARY.filter((m) => m.draws === draws && (!m.places || (place !== undefined && m.places.includes(place))));
  const ordered = [...fits.filter((m) => m.places), ...fits.filter((m) => !m.places)];
  return ordered.find((m) => !asked.has(m.title)) ?? ordered[0]!;
}

import { OPENERS, type OpenerId } from "@bardcast/domain";

/**
 * The chapter anyone can play on the home page before they sign in
 * (docs/brand.md, "Home"). All of it is written here, and nothing in it asks a
 * server for anything: another choice is another entry.
 *
 * TODO(bardcast): record these seven clips (docs/home-recordings.md). Put each
 * in `apps/web/public/demo/` and name it in `audio`; until then the words play
 * at reading speed and nothing offers a sound.
 */

/** Who's in it. The colour is their voice's; the look is one of `placeScene.looks`. */
export const CAST = {
  narrator: { name: "Narrator" },
  mara: { name: "Mara", hue: 35, look: 1 },
  tomas: { name: "Tomas", hue: 220, look: 5 },
  /** Says nothing yet. */
  third: { name: "The third", hue: 80, look: 4 },
  voice: { name: "A voice", hue: 130 },
} as const satisfies Record<string, { name: string; hue?: number; look?: number }>;
export type Who = keyof typeof CAST;

export interface Line {
  who: Who;
  line: string;
  /** Seconds in. */
  at: number;
}

export interface Scene {
  /** e.g. "/demo/open.mp3". */
  audio?: string;
  seconds: number;
  lines: Line[];
}

export interface Ending extends Scene {
  /** The question it ends on, which is the one the mist goes on to ask. */
  opener: OpenerId;
  /** Which of the others you can still see. */
  sight: Who[];
  /** How the game works, in one plain line. */
  plainly: string;
}

export interface Choice {
  id: string;
  label: string;
  /** The check, by its name in the rules. */
  skill: string;
  success: Ending;
  setback: Ending;
}

/** What you roll against, and what a stranger adds to it. */
export const DC = 12;
export const BONUS = 2;

/** Before anything happens: all there is to read, and the one thing to do. */
export const CAMP = {
  line: "A campfire burns down the road. Three travelers are resting.",
  /** What Bardcast is. */
  what: "A group chat where you and your friends stay in character.",
  action: "Hide behind some rocks",
} as const;

export const CHAPTERS = [
  { numeral: "I", title: "Campfire ahead", recap: "Three travelers were resting by a fire on the tavern road. You saw them before they saw you, and hid behind some rocks." },
  { numeral: "II", title: "Into the mist" },
] as const;

export const COLD_OPEN: Scene = {
  seconds: 17,
  lines: [
    { who: "narrator", at: 0, line: "They wake, stamp out the fire and head north. You keep well back." },
    { who: "mara", at: 3.5, line: "I'm telling you, the innkeeper didn't lock the cellar because of rats." },
    { who: "tomas", at: 6, line: "Then let's just drink on the porch and keep walking." },
    { who: "narrator", at: 9, line: "White mist comes in off the trees, and the three of them are gone. Then somebody speaks, for you alone." },
    { who: "voice", at: 13, line: "Leave your lantern dark, stranger. They don't know it's watching the road." },
  ],
};
/** The line they set off on. Until then they're waking up. */
export const WALK_FROM = 1;
/** The line that's gone on long enough to offer skipping the rest. */
export const SKIP_FROM = 2;
/** The line the mist comes down on. */
export const MIST_FROM = 3;

/**
 * Where the story has got to, from the fire to signing in. The home page is
 * `idle_camp` to `roll_result` (Landing.tsx); the last two are Mist.tsx.
 */
export type Moment = "idle_camp" | "break_camp" | "follow_party" | "mist_roll" | "mist_turn" | "roll_result" | "mist_voice" | "mist_held";

/** What the opening is up to while line `now` is said. */
export const openingMoment = (now: number): Moment => (now >= MIST_FROM ? "mist_roll" : now >= WALK_FROM ? "follow_party" : "break_camp");

/** It's the voice in the mist that asks, unless they called out to the party: then it's Mara. */
const { nobody, road } = OPENERS;

export const CHOICES: Choice[] = [
  {
    id: "answer",
    label: "Answer the voice",
    skill: "Insight",
    success: {
      seconds: 14,
      opener: "nobody",
      sight: [],
      lines: [
        { who: "voice", at: 0, line: "You heard me. Most don't. This road is empty because everyone who walked it carried a light." },
        { who: "narrator", at: 6.5, line: "Up ahead, the party's footsteps are getting quieter." },
        { who: "voice", at: 10, line: nobody },
      ],
      plainly: "You can talk to anyone in the story. Your DM decides who's listening.",
    },
    setback: {
      seconds: 13,
      opener: "nobody",
      sight: [],
      lines: [
        { who: "narrator", at: 0, line: "You ask what it wants. It laughs, and the laugh goes all the way around you." },
        { who: "narrator", at: 5.5, line: "Then there's only fog, and a chill, and the last thing it said." },
        { who: "voice", at: 9.5, line: nobody },
      ],
      plainly: "The dice can go against you. The story carries on from there, and it's often better for it.",
    },
  },
  {
    id: "hide",
    label: "Snuff the lantern and stay hidden",
    skill: "Stealth",
    success: {
      seconds: 14,
      opener: "nobody",
      sight: [],
      lines: [
        { who: "narrator", at: 0, line: "You pinch out the flame and stand still. Three sets of footsteps go on ahead, and none of them slow down." },
        { who: "voice", at: 5, line: "Good. Now, that cellar. It isn't locked to keep anyone out. It's locked from the inside." },
        { who: "voice", at: 11, line: nobody },
      ],
      plainly: "Only you heard that. In a campaign, your DM can ask you things the rest of the party never hears.",
    },
    setback: {
      seconds: 14,
      opener: "nobody",
      sight: [],
      lines: [
        { who: "narrator", at: 0, line: "The flame goes out. Then a branch snaps under your boot, loud as a dropped plate. Up ahead, the footsteps stop." },
        { who: "mara", at: 6, line: "Somebody's back there." },
        { who: "voice", at: 8, line: "Keep still. She'll give up." },
        { who: "voice", at: 11, line: nobody },
      ],
      plainly: "The dice can go against you. The story carries on from there, and it's often better for it.",
    },
  },
  {
    id: "call",
    label: "Call out and catch up to the party",
    skill: "Persuasion",
    success: {
      seconds: 13,
      opener: "road",
      sight: ["mara", "tomas", "third"],
      lines: [
        { who: "tomas", at: 0, line: "There's one more out here. Come on, before it closes." },
        { who: "narrator", at: 3.5, line: "He waves you in with them. Mara sizes you up as you walk." },
        { who: "mara", at: 7.5, line: `Alright, stray. ${road}` },
      ],
      plainly: "In a campaign, the others are your friends, each answering when they get a minute.",
    },
    setback: {
      seconds: 14,
      opener: "road",
      sight: ["mara"],
      lines: [
        { who: "narrator", at: 0, line: "Your voice comes back from three sides at once. The footsteps stop, then hurry." },
        { who: "tomas", at: 5, line: "That's not a person. Don't answer it." },
        { who: "mara", at: 8, line: `If you are one, prove it. ${road}` },
      ],
      plainly: "The dice can go against you. The story carries on from there, and it's often better for it.",
    },
  },
];

/** Which line is being said. */
export function lineAt({ lines }: Scene, seconds: number): number {
  const next = lines.findIndex((l) => l.at > seconds);
  return (next === -1 ? lines.length : next) - 1;
}

/**
 * What's on screen while line `now` is said: a new bit of narration clears away
 * what came before it. Over (-1), it's how the scene was left.
 */
export function beatOf({ lines }: Scene, now: number): Line[] {
  const last = now < 0 ? lines.length - 1 : now;
  const from = lines.map((l) => l.who).lastIndexOf("narrator", last);
  return lines.slice(Math.max(0, from), last + 1);
}

/** A real d20, so some people get the setback. */
export const throwDie = (random: () => number = Math.random): number => 1 + Math.floor(random() * 20);

export function resultOf(die: number): { total: number; made: boolean } {
  return { total: die + BONUS, made: die + BONUS >= DC };
}

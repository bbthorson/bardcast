/**
 * What happens on the walk up the home page: three choices, each in somebody's
 * own voice, and the episode they turn into. All of it is data: another stop is
 * another entry.
 *
 * TODO(bardcast): record these. Put each clip in `apps/web/public/walk/` and
 * name it in `audio`; until then a stop shows the words and offers no sound.
 * Only use a voice whose owner has said yes to it being on a public page.
 */

export interface Choice {
  /** Who's asked. An id from the sample party (`fixtures/gawain.ts`). */
  who: string;
  /** The hour, for the clock in the corner. 24 and up is Friday. */
  hour: number;
  /** What stands by the trail there. It reacts to the answer (`World.tsx`). */
  landmark: "stranger" | "camp" | "fork";
  title: string;
  /** The DM's question. */
  asks: string;
  /** The answer, word for word as recorded. */
  says: string;
  /** e.g. "/walk/gawain.mp3". */
  audio?: string;
  roll?: { value: number; tone: "fail" | "success" | "crit"; label: string };
  /** What the answer did. */
  then: string;
  /** How the game works, in one plain line. */
  plainly: string;
}

export const CHOICES: Choice[] = [
  {
    who: "gawain",
    hour: 22,
    landmark: "stranger",
    title: "Your DM asks",
    asks: "The green stranger has lifted his own head from the floor. It is looking at you. What do you say?",
    says: "Good evening. My mother raised me properly.",
    then: "The head bows. The rest of him catches up.",
    plainly: "Answer out loud, whenever you get to it. From bed at half past midnight is fine.",
  },
  {
    who: "cadoc",
    hour: 24.5,
    landmark: "camp",
    title: "The dice get a say",
    asks: "Everyone's asleep, and the stranger left his axe by the tents. Cadoc?",
    says: "I'm only going to look at it.",
    roll: { value: 3, tone: "fail", label: "sneak" },
    then: "He finds the kettle. With his foot.",
    plainly: "Risky choices get a roll, and the story sticks with the result.",
  },
  {
    who: "ysolde",
    hour: 27,
    landmark: "fork",
    title: "You pick the road",
    asks: "The road splits. Left is quick, right is quiet. Ysolde, you've got the map.",
    says: "Left. I've had enough quiet.",
    then: "Left it is. The DM writes something down.",
    plainly: "The next scene is written from what you all said.",
  },
];

export interface EpisodeLine {
  /** A party id, or the narrator. */
  who: string;
  line: string;
  /** Seconds into the clip. Only matters once there is one. */
  at: number;
}

export const EPISODE: { hour: number; title: string; body: string; audio?: string; lines: EpisodeLine[] } = {
  hour: 30.5,
  title: "You wake up to the episode",
  body: "Everyone's answers, told as one story, in your own voices if you say yes.",
  lines: [
    { who: "narrator", line: "The head opened its eyes.", at: 0 },
    { who: "gawain", line: "“Good evening. My mother raised me properly.”", at: 4 },
    { who: "cadoc", line: "“I'm only going to look at it.”", at: 9 },
    { who: "ysolde", line: "“Left. I've had enough quiet.”", at: 13 },
  ],
};

/** Which line of the episode is being heard. */
export function lineAt(seconds: number): number {
  const next = EPISODE.lines.findIndex((l) => l.at > seconds);
  return (next === -1 ? EPISODE.lines.length : next) - 1;
}

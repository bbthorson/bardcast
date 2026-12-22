/**
 * The shape of the walk: how far the party has gone for a scroll position, where
 * the trail runs, and how much of a stop's story has been told. Pure numbers, so
 * it can be tested without a page.
 *
 * Up is forward. The party stays put on screen and the woods come down past
 * them; `up` is a distance along the trail from the fire, in pixels.
 */

/** Scroll spent at a stop, while the party stands still and the card is up. */
const HOLD = 400;
/** Scroll spent walking between stops, and from the last one to the open place. */
const LEG = 420;
/** The first one is longer, so nothing up ahead shows behind the headline. */
const FIRST_LEG = 680;
const LAST_LEG = 460;
/** How long a card takes to come and go, either side of its hold. */
const FADE = 70;

export const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const ease = (k: number) => k * k * (3 - 2 * k);

export interface Stop {
  /** Scroll positions where the hold starts and ends. */
  from: number;
  to: number;
  /** How far up the trail it is. */
  up: number;
}

export interface Walk {
  stops: Stop[];
  /** The last scroll position. */
  end: number;
  /** How far up the trail that is. */
  length: number;
}

export function planWalk(stopCount: number): Walk {
  const stops = Array.from({ length: stopCount }, (_, i): Stop => {
    const up = FIRST_LEG + LEG * i;
    const from = up + HOLD * i;
    return { from, to: from + HOLD, up };
  });
  const length = FIRST_LEG + LEG * (stopCount - 1) + LAST_LEG;
  return { stops, length, end: length + HOLD * stopCount };
}

/** How far up the trail the party is. Holds still at each stop. */
export function travelled(walk: Walk, scroll: number): number {
  let held = 0;
  for (const s of walk.stops) held += clamp(scroll - s.from, 0, HOLD);
  return clamp(scroll - held, 0, walk.length);
}

/** How present a stop's card is, 0–1. */
export function cardShown(stop: Stop, scroll: number): number {
  return Math.min(clamp((scroll - stop.from + FADE) / FADE), clamp((stop.to + FADE - scroll) / FADE));
}

/** How much of a choice has been told: asked, then answered, then what it did. */
export type Beat = 0 | 1 | 2;

/** Scrolling tells the story too, so nobody has to press anything to follow it. */
export function beatAt(stop: Stop, scroll: number): Beat {
  const k = (scroll - stop.from) / HOLD;
  return k > 0.6 ? 2 : k > 0.3 ? 1 : 0;
}

/** Straight lines between known points: the hour for a scroll position. */
export function between(points: ReadonlyArray<readonly [at: number, value: number]>, v: number): number {
  for (let i = 1; i < points.length; i++) {
    const [a, x] = points[i - 1]!;
    const [b, y] = points[i]!;
    if (v <= b) return b === a ? y : x + ((y - x) * (v - a)) / (b - a);
  }
  return points.at(-1)![1];
}

/** How far the trail has wandered from the middle of the page, at a height. Straight at both ends. */
export function trailX(walk: Walk, up: number): number {
  return 58 * Math.sin(up / 170) * clamp(up / 160) * clamp((walk.length - up) / 200);
}

/** "Thu 10:00 pm", to the nearest five minutes. Hours of 24 and up are Friday. */
export function clockOf(hour: number): string {
  const minutes = Math.round((hour * 60) / 5) * 5;
  const h = Math.floor(minutes / 60);
  const clock = `${h % 12 || 12}:${String(minutes % 60).padStart(2, "0")}`;
  return `${h < 24 ? "Thu" : "Fri"} ${clock} ${h % 24 >= 12 ? "pm" : "am"}`;
}

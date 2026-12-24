import { placeScene as paint } from "@bardcast/brand";
import { useEffect, useState } from "react";

/**
 * A small pixel person, for strangers and for characters without an rpg.actor
 * sprite. One drawing, coloured by letter: hair, skin, shirt, cloak and so on.
 */
const BODY = [
  "................",
  "....oooooooo....",
  "...ohhhhhhhho...",
  "...ohhhhhhhho...",
  "...ohssssssho...",
  "...ossessesso...",
  "...osssssssso...",
  "...osssssssso...",
  "...osssssssso...",
  "..oocsssssscoo..",
  ".oacccsssscccao.",
  ".oasccccccccsao.",
  ".oaskkkttkkksao.",
  ".oaoccccccccoao.",
];
/** Walking away from you: the back of the head and the cloak. */
const BACK = [...BODY.slice(0, 4), ...Array<string>(5).fill("...ohhhhhhhho..."), "..ooaaaaaaaaoo..", ...Array<string>(4).fill(".oaaaaaaaaaaaao.")];
const STAND = ["..oollloollloo..", "...offfoofffo...", "...oooo..oooo..."];
const STEP = ["..oollloollloo..", "...oooo.offfo...", "........ooooo..."];
/** Sitting on the ground with their eyes shut. */
const REST = ["................", "................", ...BODY.map((row) => row.replaceAll("e", "s")), ".oolllllllllloo."];
const mirror = (rows: string[]) => rows.map((r) => [...r].reverse().join(""));

/** One path per colour, so a figure is a handful of shapes rather than 200 squares. */
function pathsOf(rows: string[]): { all: string; by: Array<[string, string]> } {
  const by = new Map<string, string>();
  let all = "";
  rows.forEach((row, y) =>
    [...row].forEach((c, x) => {
      if (c === ".") return;
      const square = `M${x} ${y}h1.03v1.03h-1.03z`;
      by.set(c, (by.get(c) ?? "") + square);
      all += square;
    }),
  );
  return { all, by: [...by] };
}

const strides = (body: string[]) => [STAND, STEP, STAND, mirror(STEP)].map((legs) => pathsOf([...body, ...legs]));
const FRAMES = strides(BODY);
const FRAMES_BACK = strides(BACK);
const FRAMES_REST = [pathsOf(REST)];
const SIZE = 3.5;

interface Looks {
  /** Which of `placeScene.looks` they wear. "ghost" is someone who hasn't been made yet. */
  look: number | "ghost";
  cloak?: string | undefined;
  /** The paper edge round them. */
  edge?: string;
  /** Someone being made: which parts of them are there yet. The rest is ghost. */
  made?: { cloak: boolean; clothes: boolean; face: boolean };
}

/** Drawn around its foot at (0, 0), like every other piece. Walks on the spot while `walking`. */
export function Figure({ walking = false, ...looks }: Looks & { walking?: boolean; back?: boolean; resting?: boolean }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!walking) return;
    const timer = window.setInterval(() => setStep((s) => (s + 1) % FRAMES.length), 130);
    return () => window.clearInterval(timer);
  }, [walking]);
  return <Pose {...looks} step={walking ? step : 0} />;
}

/** A figure held in one step, for a scene that moves them itself. Any whole number is a step. */
export function Pose({ look, cloak, made, edge = paint.cutout.stranger, edgeWidth = 1.8, step = 0, back = false, resting = false }: Looks & { edgeWidth?: number; step?: number; back?: boolean; resting?: boolean }) {
  const frames = resting ? FRAMES_REST : back ? FRAMES_BACK : FRAMES;
  const frame = frames[step % frames.length]!;
  const fill = colorsOf(look, cloak, made);
  return (
    <g transform={`translate(${-8 * SIZE} ${-17 * SIZE}) scale(${SIZE})`}>
      <ellipse cx={8} cy={17} rx={7.5} ry={2} fill={paint.soot} fillOpacity={0.4} />
      <path d={frame.all} fill="none" stroke={edge} strokeWidth={edgeWidth} strokeLinejoin="round" />
      {frame.by.map(([c, d]) => (
        <path key={c} d={d} fill={fill(c)} />
      ))}
    </g>
  );
}

function colorsOf(look: Looks["look"], cloak: string | undefined, made?: Looks["made"]): (letter: string) => string | undefined {
  const ghost = (letter: string) => (letter === "o" || letter === "e" ? paint.ghost.line : paint.ghost.body);
  if (look === "ghost") return ghost;
  const { hair, skin, shirt } = paint.looks[look % paint.looks.length]!;
  const fig = paint.figure;
  const fill: Record<string, string> = { o: fig.outline, e: fig.outline, h: hair, s: skin, c: shirt, a: cloak ?? shirt, t: fig.trim, k: fig.belt, l: fig.legs, f: fig.boots };
  if (!made) return (letter) => fill[letter];
  const whole = made.cloak && made.clothes && made.face;
  const there = (letter: string) =>
    letter === "o" ? whole : letter === "a" ? made.cloak : "hse".includes(letter) ? made.face : made.clothes;
  return (letter) => (there(letter) ? fill[letter] : ghost(letter));
}

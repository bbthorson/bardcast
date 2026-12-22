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
const STAND = ["..oollloollloo..", "...offfoofffo...", "...oooo..oooo..."];
const STEP = ["..oollloollloo..", "...oooo.offfo...", "........ooooo..."];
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

const FRAMES = [STAND, STEP, STAND, mirror(STEP)].map((legs) => pathsOf([...BODY, ...legs]));
const SIZE = 3.5;

/** Drawn around its foot at (0, 0), like every other piece. */
export function Figure({ look, cloak, edge = paint.cutout.stranger, walking = false }: { look: number; cloak?: string; edge?: string; walking?: boolean }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!walking) return;
    const timer = window.setInterval(() => setStep((s) => (s + 1) % FRAMES.length), 130);
    return () => window.clearInterval(timer);
  }, [walking]);

  const { hair, skin, shirt } = paint.looks[look % paint.looks.length]!;
  const fig = paint.figure;
  const fill: Record<string, string> = { o: fig.outline, e: fig.outline, h: hair, s: skin, c: shirt, a: cloak ?? shirt, t: fig.trim, k: fig.belt, l: fig.legs, f: fig.boots };
  const frame = FRAMES[walking ? step : 0]!;
  return (
    <g transform={`translate(${-8 * SIZE} ${-17 * SIZE}) scale(${SIZE})`}>
      <ellipse cx={8} cy={17} rx={7.5} ry={2} fill={paint.soot} fillOpacity={0.4} />
      <path d={frame.all} fill="none" stroke={edge} strokeWidth={1.8} strokeLinejoin="round" />
      {frame.by.map(([c, d]) => (
        <path key={c} d={d} fill={fill[c]} />
      ))}
    </g>
  );
}

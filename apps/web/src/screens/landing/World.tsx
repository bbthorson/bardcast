import { color, placeScene, scene, walkScene } from "@bardcast/brand";
import { memo, type ReactNode } from "react";
import { Stranger } from "../../components/place/Figure.js";
import { PIECES } from "../../components/place/pieces.js";
import { trailX, type Walk } from "./path.js";
import type { Choice } from "./story.js";

/**
 * The woods the party walks up through. Everything is drawn once, from the top
 * of the trail down to the fire, with x = 0 in the middle of the page; the page
 * slides the whole thing down as the party climbs.
 */
export interface Ground {
  walk: Walk;
  /** Half the width that needs trees. */
  half: number;
  height: number;
  /** Where the front of the party stands on screen: the trail's distance 0. */
  lead: number;
  /** Where the fire is before anyone sets off. */
  fireY: number;
  /** A wide screen keeps its cards on the left and its landmarks on the right. */
  wide: boolean;
}

const ABOVE = 120;
const BELOW = 160;

/** The same scatter every time. */
function dealer(seed: number): () => number {
  let q = seed;
  return () => (q = (q * 16807) % 2147483647) / 2147483647;
}

function Layer({ ground, half = ground.half, className, opacity, children }: { ground: Ground; half?: number; className?: string; opacity?: number; children: ReactNode }) {
  const top = -ground.walk.length - ABOVE;
  const height = ground.height + BELOW - top;
  return (
    <svg
      aria-hidden
      className={className}
      width={half * 2}
      height={height}
      viewBox={`${-half} ${top} ${half * 2} ${height}`}
      style={{ position: "absolute", left: "50%", marginLeft: -half, top, display: "block", opacity, pointerEvents: "none" }}
    >
      {children}
    </svg>
  );
}

export function landmarkAt(ground: Ground, stop: number): { x: number; y: number } {
  const { up } = ground.walk.stops[stop]!;
  const x = trailX(ground.walk, up);
  return { x: x + (ground.wide || x < 0 ? 108 : -108), y: ground.lead - up };
}

/** Trail, trees and grass. `fork` is the stop where the road splits (if it does), `taken` once somebody has picked. */
export const Woods = memo(function Woods({ ground, fork, taken = false }: { ground: Ground; fork?: number; taken?: boolean }) {
  const { walk, half, height, lead, fireY } = ground;
  const r = dealer(11);
  const top = -walk.length - ABOVE;
  const x = (y: number) => trailX(walk, lead - y);

  const forkY = lead - (walk.stops[fork ?? 0]?.up ?? 0) - 40;
  const forkX = x(forkY);
  const branch = `M${forkX.toFixed(1)} ${forkY}C${forkX + 10} ${forkY - 80} ${forkX + 60} ${forkY - 110} ${forkX + 110} ${forkY - 170}S${forkX + 240} ${forkY - 330} ${half + 80} ${forkY - 400}`;
  const onBranch = (tx: number, ty: number) => fork !== undefined && tx > forkX + 20 && ty < forkY && ty > forkY - 460 && (half < 300 || Math.abs(ty - (forkY - 130 - 270 * ((tx - forkX) / (half - forkX)))) < 110);

  let trail = "";
  for (let y = top; y <= height + BELOW; y += 20) trail += `${trail ? "L" : "M"}${x(y).toFixed(1)} ${y}`;

  let trunks = "", near = "", far = "", grass = "", stones = "";
  const stopYs = walk.stops.map((s) => lead - s.up);
  for (let y = top; y < height + BELOW; y += 46) {
    for (const side of [-1, 1]) {
      for (let out = 92 + r() * 80; out < half + 60; out += 80 + r() * 90) {
        const tx = x(y) + side * out;
        const ty = y + r() * 26;
        const h = 50 + r() * 30;
        const pick = r();
        if (stopYs.some((s) => ty > s - 90 && ty < s + 60 && Math.abs(tx) < 230)) continue;
        if ((ty > fireY - 130 && Math.abs(tx) < 160) || onBranch(tx, ty)) continue;
        const w = h * 0.36;
        const f = (n: number) => n.toFixed(1);
        trunks += `M${f(tx - 3)} ${f(ty)}h6v9h-6z`;
        const tree = `M${f(tx - w)} ${f(ty)}L${f(tx)} ${f(ty - h * 0.62)}L${f(tx + w)} ${f(ty)}zM${f(tx - w * 0.75)} ${f(ty - h * 0.36)}L${f(tx)} ${f(ty - h)}L${f(tx + w * 0.75)} ${f(ty - h * 0.36)}z`;
        if (pick > 0.5) near += tree;
        else far += tree;
      }
    }
    grass += `M${((r() - 0.5) * 2 * half).toFixed(0)} ${(y + r() * 40).toFixed(0)}l3 -8l3 8`;
    stones += `M${(x(y) + (r() - 0.5) * 40).toFixed(0)} ${y}h5v3h-5z`;
  }

  const paint = walkScene.trail;
  return (
    <Layer ground={ground}>
      <path d={grass} fill="none" stroke={placeScene.outdoor.grass} strokeWidth={2} />
      {fork !== undefined && (
        <g fill="none" strokeLinecap="round" style={{ opacity: taken ? 0.25 : 1, transition: "opacity 900ms ease" }}>
          <path d={branch} stroke={paint.edge} strokeWidth={60} />
          <path d={branch} stroke={paint.path} strokeWidth={48} />
        </g>
      )}
      <g fill="none" strokeLinecap="round">
        <path d={trail} stroke={paint.edge} strokeWidth={66} />
        <path d={trail} stroke={paint.path} strokeWidth={54} />
      </g>
      <path d={stones} fill={paint.stone} />
      <path d={trunks} fill={placeScene.wood.dark} />
      <path d={far} fill={walkScene.trees[1]} />
      <path d={near} fill={walkScene.trees[0]} />
    </Layer>
  );
});

/**
 * One voice's smoke. It starts where they spoke and drifts up the trail from
 * there, so what you walk into at the top is made of everyone you heard.
 */
export const VoiceSmoke = memo(function VoiceSmoke({ ground, lane, tint, from, heard }: { ground: Ground; /** Which side of the trail it keeps to, -1 to 1. */ lane: number; tint: string; /** How far up the trail. */ from: number; heard: boolean }) {
  const { walk, lead } = ground;
  const r = dealer(7 + Math.round((lane + 1) * 90));
  const id = `walk-smoke-${Math.round((lane + 1) * 100)}`;
  const puffs = [];
  for (let up = from; up < walk.length + 80; up += 26) {
    const thin = Math.min(1, (up - from + 60) / 240);
    const cx = trailX(walk, up) + lane * 36 + Math.sin(up / 88 + lane * 4) * 28;
    const lean = Math.cos(up / 88 + lane * 4) * 18;
    puffs.push(<ellipse key={up} rx={(22 + r() * 14) * thin + 4} ry={76 + r() * 26} transform={`translate(${cx.toFixed(1)} ${(lead - up).toFixed(1)}) rotate(${lean.toFixed(0)})`} fill={`url(#${id})`} />);
  }
  return (
    <Layer ground={ground} half={195} className="bc-drift" opacity={heard ? 1 : 0}>
      <defs>
        <radialGradient id={id}>
          <stop offset="0" stopColor={tint} stopOpacity={0.34} />
          <stop offset="0.55" stopColor={tint} stopOpacity={0.14} />
          <stop offset="1" stopColor={tint} stopOpacity={0} />
        </radialGradient>
      </defs>
      {puffs}
    </Layer>
  );
});

/** The bank of smoke across the top of the trail. */
export const Mist = memo(function Mist({ ground }: { ground: Ground }) {
  const r = dealer(23);
  const { walk, half } = ground;
  return (
    <Layer ground={ground} className="bc-drift">
      <defs>
        <radialGradient id="walk-mist">
          <stop offset="0" stopColor={scene.smokeBanks[0]} stopOpacity={0.36} />
          <stop offset="1" stopColor={scene.smokeBanks[0]} stopOpacity={0} />
        </radialGradient>
      </defs>
      {Array.from({ length: Math.round(half / 14) }, (_, i) => (
        <ellipse key={i} cx={(r() - 0.5) * 2 * half} cy={-walk.length - 60 + r() * 260} rx={150 + r() * 70} ry={80 + r() * 40} fill="url(#walk-mist)" />
      ))}
    </Layer>
  );
});

/** What stands beside the trail at a choice, and what it does once the choice is made. */
export function Landmark({ kind, done }: { kind: Choice["landmark"]; done: boolean }) {
  switch (kind) {
    case "stranger":
      return <Stranger bowing={done} />;
    case "camp":
      return (
        <>
          {[
            { x: -14, y: -16, s: 0.7 },
            { x: 26, y: 6, s: 0.8 },
          ].map(({ x, y, s }) => (
            <g key={x} transform={`translate(${x} ${y}) scale(${s})`}>
              {PIECES.tent({ seed: 0 })}
              <path d="M-14 0L0 -46L14 0z" fill={scene.ember} style={{ opacity: done ? 1 : 0, transition: "opacity 200ms ease" }} />
            </g>
          ))}
        </>
      );
    case "fork":
      return (
        <>
          <ellipse rx={20} ry={5} fill={placeScene.soot} fillOpacity={0.4} />
          <path d="M-4 0V-72H4V0z" fill={placeScene.wood.mid} />
          <path d="M8 -66H-30L-40 -57L-30 -48H8z" fill={done ? color.vellum : placeScene.wood.light} style={{ transition: "fill 400ms ease" }} />
          <path d="M-8 -42H30L40 -33L30 -24H-8z" fill={placeScene.wood.light} />
        </>
      );
  }
}

/** A chapter's place on the trail, once it's told. */
export function Milestone() {
  return (
    <>
      <ellipse rx={34} ry={8} fill={placeScene.soot} fillOpacity={0.4} />
      <path d="M-19 -62H19L36 -32L24 0H-24L-36 -32z" fill={color.vellumLine} />
      <path d="M-14 -54H14L27 -32L14 -10H-14L-27 -32z" fill={color.feltWorn} />
      <path d="M-7 -44H7M-7 -20H7M0 -44V-20" stroke={color.chalk} strokeWidth={4} />
    </>
  );
}

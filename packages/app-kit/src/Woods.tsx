import { placeScene, walkScene } from "@bardcast/brand";
import { memo, useMemo, type ReactNode } from "react";
import { useViewport } from "./motion.js";

export const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));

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

/** How far the trail has wandered from the middle of the page, at a height. Straight at both ends. */
export function trailX(walk: Walk, up: number): number {
  return 58 * Math.sin(up / 170) * clamp(up / 160) * clamp((walk.length - up) / 200);
}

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
export function dealer(seed: number): () => number {
  let q = seed;
  return () => (q = (q * 16807) % 2147483647) / 2147483647;
}

/** One sheet of the drawing, lined up with the others. */
export function WoodsLayer({ ground, half = ground.half, className, opacity, children }: { ground: Ground; half?: number; className?: string; opacity?: number; children: ReactNode }) {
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
    <WoodsLayer ground={ground}>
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
    </WoodsLayer>
  );
});

/** One screen of trail, straight up the middle. */
const HERE: Walk = { stops: [], length: 0, end: 0 };

/**
 * The woods behind every signed-in page, in every app. They stay put while the
 * page moves over them. `clearing` is where a fire is, down from the top of the
 * screen: the trees stand back from it. `children` go in front of the trees.
 */
export const WoodsBackdrop = memo(function WoodsBackdrop({ clearing, children }: { clearing?: number | undefined; children?: ReactNode }) {
  const { vw, vh } = useViewport();
  const ground = useMemo<Ground>(
    () => ({ walk: HERE, half: Math.ceil(vw / 2) + 30, height: vh, lead: vh, fireY: clearing ?? vh * 2, wide: false }),
    [vw, vh, clearing],
  );
  return (
    <div aria-hidden style={{ position: "fixed", inset: 0, zIndex: -1, overflow: "hidden", background: walkScene.ground }}>
      <Woods ground={ground} />
      {children}
    </div>
  );
});

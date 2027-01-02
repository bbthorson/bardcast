import { useViewport } from "@bardcast/app-kit";
import { forestScene, placeScene } from "@bardcast/brand";
import { memo, useId, useMemo, type ReactNode } from "react";

export const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
/** 0 to 1, slow at both ends. */
export const ease = (k: number) => k * k * (3 - 2 * k);

export interface Stop {
  /** How far up the trail it is. */
  up: number;
}

export interface Walk {
  stops: Stop[];
  /** How far up it goes. */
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
}

const ABOVE = 120;
const BELOW = 160;

/** The same scatter every time. */
export function dealer(seed: number): () => number {
  let q = seed;
  return () => (q = (q * 16807) % 2147483647) / 2147483647;
}

/** A tree standing at (x, y), as a path. */
function treeAt(x: number, y: number, h: number): string {
  const w = h * 0.36;
  const f = (n: number) => n.toFixed(1);
  return `M${f(x - w)} ${f(y)}L${f(x)} ${f(y - h * 0.62)}L${f(x + w)} ${f(y)}zM${f(x - w * 0.75)} ${f(y - h * 0.36)}L${f(x)} ${f(y - h)}L${f(x + w * 0.75)} ${f(y - h * 0.36)}z`;
}

/** One sheet of the drawing, lined up with the others. */
export function WoodsLayer({ ground, half = ground.half, className, opacity, children }: { ground: Ground; half?: number; className?: string; opacity?: number; children: ReactNode }) {
  const top = -ground.walk.length - ABOVE;
  const height = ground.height + BELOW - top;
  return (
    <svg
      aria-hidden
      className={`pointer-events-none absolute left-1/2 block ${className ?? ""}`}
      width={half * 2}
      height={height}
      viewBox={`${-half} ${top} ${half * 2} ${height}`}
      style={{ marginLeft: -half, top, opacity }}
    >
      {children}
    </svg>
  );
}

/** Trail, trees and grass. The trees stand back from each stop. */
export const Woods = memo(function Woods({ ground }: { ground: Ground }) {
  const { walk, half, height, lead, fireY } = ground;
  const r = dealer(11);
  const top = -walk.length - ABOVE;
  const x = (y: number) => trailX(walk, lead - y);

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
        if (ty > fireY - 130 && Math.abs(tx) < 160) continue;
        const f = (n: number) => n.toFixed(1);
        trunks += `M${f(tx - 3)} ${f(ty)}h6v9h-6z`;
        const tree = treeAt(tx, ty, h);
        if (pick > 0.5) near += tree;
        else far += tree;
      }
    }
    grass += `M${((r() - 0.5) * 2 * half).toFixed(0)} ${(y + r() * 40).toFixed(0)}l3 -8l3 8`;
    stones += `M${(x(y) + (r() - 0.5) * 40).toFixed(0)} ${y}h5v3h-5z`;
  }

  const paint = forestScene.trail;
  return (
    <WoodsLayer ground={ground}>
      <path d={grass} fill="none" stroke={forestScene.grass} strokeWidth={2} />
      <g fill="none" strokeLinecap="round">
        <path d={trail} stroke={paint.edge} strokeWidth={66} />
        <path d={trail} stroke={paint.path} strokeWidth={54} />
      </g>
      <path d={stones} fill={paint.stone} />
      <path d={trunks} fill={placeScene.wood.dark} />
      <path d={far} fill={forestScene.trees[1]} />
      <path d={near} fill={forestScene.trees[0]} />
    </WoodsLayer>
  );
});

/** How long a stretch of road is before it's the same again: a whole number of the rows trees stand in. */
const STRETCH = 46 * 24;

/**
 * The road going by behind a party that's walking down the page, towards you, so
 * it slides up as they go. It never runs out: one stretch, drawn again as often as
 * it takes. `walked` only ever goes up, and moving there takes `ms`.
 */
export const PassingRoad = memo(function PassingRoad({ walked, ms }: { walked: number; ms: number }) {
  const { vw, vh } = useViewport();
  const id = useId();
  const half = Math.ceil(vw / 2) + 30;
  const stretch = useMemo(() => {
    const r = dealer(11);
    let trunks = "", near = "", far = "", grass = "", stones = "";
    const f = (n: number) => n.toFixed(1);
    for (let y = 0; y < STRETCH; y += 46) {
      for (const side of [-1, 1]) {
        for (let out = 92 + r() * 80; out < half + 60; out += 80 + r() * 90) {
          const tx = side * out;
          const ty = y + r() * 26;
          const h = 50 + r() * 30;
          trunks += `M${f(tx - 3)} ${f(ty)}h6v9h-6z`;
          if (r() > 0.5) near += treeAt(tx, ty, h);
          else far += treeAt(tx, ty, h);
        }
      }
      grass += `M${((r() - 0.5) * 2 * half).toFixed(0)} ${(y + r() * 40).toFixed(0)}l3 -8l3 8`;
      stones += `M${((r() - 0.5) * 40).toFixed(0)} ${y}h5v3h-5z`;
    }
    return { trunks, near, far, grass, stones };
  }, [half]);
  const paint = forestScene.trail;
  // One more each way than can be seen: they're still coming from where they were.
  const first = Math.floor(walked / STRETCH) - 1;
  const copies = Array.from({ length: Math.ceil(vh / STRETCH) + 3 }, (_, i) => first + i);
  return (
    <div aria-hidden className="fixed inset-0 -z-1 overflow-hidden" style={{ background: forestScene.ground }}>
      <svg className="absolute top-0 left-1/2 block overflow-visible will-change-transform" width={1} height={1} style={{ transform: `translateY(${-walked}px)`, transition: `transform ${ms}ms linear` }}>
        <defs>
          <g id={id}>
            <path d={stretch.grass} fill="none" stroke={forestScene.grass} strokeWidth={2} />
            <path d={`M0 0V${STRETCH}`} stroke={paint.edge} strokeWidth={66} />
            <path d={`M0 0V${STRETCH}`} stroke={paint.path} strokeWidth={54} />
            <path d={stretch.stones} fill={paint.stone} />
            <path d={stretch.trunks} fill={placeScene.wood.dark} />
            <path d={stretch.far} fill={forestScene.trees[1]} />
            <path d={stretch.near} fill={forestScene.trees[0]} />
          </g>
        </defs>
        {copies.map((n) => (
          <use key={n} href={`#${id}`} y={n * STRETCH} />
        ))}
      </svg>
    </div>
  );
});

/** One screen of trail, straight up the middle. */
const HERE: Walk = { stops: [], length: 0 };

/**
 * The woods behind every signed-in page. They stay put while the
 * page moves over them. `clearing` is where a fire is, down from the top of the
 * screen: the trees stand back from it. `children` go in front of the trees.
 * `walked` slides the trees down by up to `ABOVE`, as `transition` says, for somebody walking up the trail.
 */
export const WoodsBackdrop = memo(function WoodsBackdrop({ clearing, walked = 0, transition, children }: { clearing?: number | undefined; walked?: number; transition?: string; children?: ReactNode }) {
  const { vw, vh } = useViewport();
  const ground = useMemo<Ground>(
    () => ({ walk: HERE, half: Math.ceil(vw / 2) + 30, height: vh, lead: vh, fireY: clearing ?? vh * 2 }),
    [vw, vh, clearing],
  );
  return (
    <div aria-hidden className="fixed inset-0 -z-1 overflow-hidden" style={{ background: forestScene.ground }}>
      <div className="absolute inset-0" style={{ transform: `translateY(${Math.min(walked, ABOVE)}px)`, transition }}>
        <Woods ground={ground} />
      </div>
      {children}
    </div>
  );
});

/** A clearing with the trees round it, filling a place that's out in the open. */
export const Clearing = ({ width, height }: { width: number; height: number }) => (
  <>
    <path d={`M0 0H${width}V110H0z`} fill={forestScene.clearing.sky} />
    <path d={`M0 110V60L22 24L44 62L70 18L98 64L126 34L150 66L182 22L212 64L240 36L264 66L296 20L326 62L352 32L${width} 66V110z`} fill={forestScene.clearing.trees} />
    <path d={`M0 100Q${width / 2} 82 ${width} 100V${height}H0z`} fill={forestScene.clearing.ground} />
    <path
      d="M30 200l3 -8l3 8M150 150l3 -8l3 8M248 178l3 -8l3 8M360 236l3 -8l3 8M44 300l3 -8l3 8M210 372l3 -8l3 8M330 384l3 -8l3 8"
      stroke={forestScene.grass}
      strokeWidth={2}
      fill="none"
    />
  </>
);

import { scene } from "@bardcast/brand";
import { createElement, useMemo, type CSSProperties, type ReactNode } from "react";

/** The hearth: three layers of flickering flame bars on crossed logs, with embers. */
export function Fire({ motion }: { motion: boolean }) {
  return useMemo(() => {
    let seed = 0x9e3779b9;
    const r = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const e = createElement;
    const flames: ReactNode[] = [];
    [
      { n: 17, bw: 8, p: 9, hm: 150 },
      { n: 13, bw: 7, p: 8, hm: 118 },
      { n: 9, bw: 5, p: 7, hm: 74 },
    ].forEach((L, li) => {
      for (let i = 0; i < L.n; i++) {
        const off = i - (L.n - 1) / 2;
        const env = Math.exp(-((off / (L.n / 3.4)) ** 2));
        const h = Math.max(10, L.hm * env * (0.7 + 0.3 * r()));
        const x = 100 + off * L.p + (r() - 0.5) * 2;
        const dur = (0.32 + r() * 0.5).toFixed(2);
        const del = (-r()).toFixed(2);
        flames.push(
          e("rect", {
            key: `f${li}-${i}`,
            x: (x - L.bw / 2).toFixed(1),
            y: (178 - h).toFixed(1),
            width: L.bw,
            height: h.toFixed(1),
            rx: L.bw / 2,
            fill: scene.flame[li],
            style: motion ? { transformBox: "fill-box", transformOrigin: "50% 100%", animation: `bcFlick ${dur}s ease-in-out ${del}s infinite alternate` } : undefined,
          }),
        );
      }
    });
    const embers = motion
      ? Array.from({ length: 7 }, (_, i) =>
          e("circle", {
            key: `e${i}`,
            cx: 82 + r() * 36,
            cy: 120 + r() * 20,
            r: 1.6,
            fill: scene.ember,
            style: { "--dx": `${((r() - 0.5) * 50).toFixed(0)}px`, animation: `bcEmber ${(2.6 + r() * 2).toFixed(2)}s ease-out ${(-r() * 4).toFixed(2)}s infinite` } as CSSProperties,
          }),
        )
      : [];
    return (
      <svg viewBox="0 0 200 220" width="100%" height="100%" aria-hidden style={{ overflow: "visible", display: "block" }}>
        <defs>
          <radialGradient id="fire-glow">
            <stop offset="0%" stopColor={scene.flame[1]} stopOpacity={0.55} />
            <stop offset="100%" stopColor={scene.flame[0]} stopOpacity={0} />
          </radialGradient>
        </defs>
        <ellipse cx={100} cy={184} rx={110} ry={34} fill="url(#fire-glow)" />
        {flames}
        <rect x={30} y={176} width={140} height={13} rx={6.5} fill={scene.logs[0]} transform="rotate(-9 100 182)" />
        <rect x={30} y={176} width={140} height={13} rx={6.5} fill={scene.logs[1]} transform="rotate(9 100 182)" />
        {embers}
      </svg>
    );
  }, [motion]);
}

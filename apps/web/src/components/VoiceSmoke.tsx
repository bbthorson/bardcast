import { dealer, trailX, WoodsLayer, type Ground } from "../lands/forest.js";
import { memo } from "react";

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
    <WoodsLayer ground={ground} half={195} className="bc-drift" opacity={heard ? 1 : 0}>
      <defs>
        <radialGradient id={id}>
          <stop offset="0" stopColor={tint} stopOpacity={0.34} />
          <stop offset="0.55" stopColor={tint} stopOpacity={0.14} />
          <stop offset="1" stopColor={tint} stopOpacity={0} />
        </radialGradient>
      </defs>
      {puffs}
    </WoodsLayer>
  );
});

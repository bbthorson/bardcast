import { dealer, trailX, WoodsLayer, type Ground } from "@bardcast/app-kit";
import { color, placeScene, scene } from "@bardcast/brand";
import { memo } from "react";
import { Stranger } from "../../components/place/Figure.js";
import { PIECES } from "../../components/place/pieces.js";
import type { Choice } from "./story.js";

export function landmarkAt(ground: Ground, stop: number): { x: number; y: number } {
  const { up } = ground.walk.stops[stop]!;
  const x = trailX(ground.walk, up);
  return { x: x + (ground.wide || x < 0 ? 108 : -108), y: ground.lead - up };
}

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

/** The bank of smoke across the top of the trail. */
export const Mist = memo(function Mist({ ground }: { ground: Ground }) {
  const r = dealer(23);
  const { walk, half } = ground;
  return (
    <WoodsLayer ground={ground} className="bc-drift">
      <defs>
        <radialGradient id="walk-mist">
          <stop offset="0" stopColor={scene.smokeBanks[0]} stopOpacity={0.36} />
          <stop offset="1" stopColor={scene.smokeBanks[0]} stopOpacity={0} />
        </radialGradient>
      </defs>
      {Array.from({ length: Math.round(half / 14) }, (_, i) => (
        <ellipse key={i} cx={(r() - 0.5) * 2 * half} cy={-walk.length - 60 + r() * 260} rx={150 + r() * 70} ry={80 + r() * 40} fill="url(#walk-mist)" />
      ))}
    </WoodsLayer>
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

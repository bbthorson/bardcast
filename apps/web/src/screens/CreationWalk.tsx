import { useReducedMotion, useViewport, clamp, trailX, Woods, type Ground } from "@bardcast/app-kit";
import { color, font, placeScene, scene, voiceColor, walkScene } from "@bardcast/brand";
import { placeTemplate, type Creation } from "@bardcast/domain";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pose } from "../components/place/Figure.js";
import { TRAIL, walked } from "./walkProgress.js";
import { Fire } from "./landing/Fire.js";
import { ease } from "./landing/path.js";
import { VoiceSmoke } from "./landing/World.js";

/** Where they stand, up from the bottom of the screen. */
const FROM_BOTTOM = 64;
/** From where they stop to the tavern's step. */
const TO_DOOR = 62;
const SPEED = 190;

/** Everyone gets one look and keeps it, from the ghost at the fire to the tavern. */
export function lookOf(id: string): number {
  let n = 0;
  for (const c of id) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return n % placeScene.looks.length;
}

/** Walks from wherever they were to `goal`. Someone coming back is already where they'd got to. */
function useTravel(goal: number, still: boolean): { up: number; walking: boolean } {
  const [up, setUp] = useState(goal);
  const now = useRef(goal);
  useEffect(() => {
    const from = now.current;
    if (from === goal) return;
    const ms = still ? 0 : clamp((Math.abs(goal - from) / SPEED) * 1000, 700, 4500);
    const start = performance.now();
    let raf = requestAnimationFrame(function step(t) {
      const k = ms ? clamp((t - start) / ms) : 1;
      now.current = from + (goal - from) * ease(k);
      if (k === 1) now.current = goal;
      setUp(now.current);
      if (k < 1) raf = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(raf);
  }, [goal, still]);
  return { up, walking: up !== goal };
}

/** The woods behind session zero: whoever they're making, walking up to the tavern as they answer. */
export function CreationWalk({ id, creation, hue, entering }: { id: string; creation: Pick<Creation, "status" | "turns" | "settled" | "name">; hue: number; /** Kept: in they go. */ entering: boolean }) {
  const still = useReducedMotion();
  const { vw, vh } = useViewport();
  const lead = vh - FROM_BOTTOM;
  const ground = useMemo<Ground>(
    () => ({ walk: TRAIL, half: Math.min(980, Math.ceil(vw / 2) + 30), height: vh, lead, fireY: lead, wide: false }),
    [vw, vh, lead],
  );
  const { up, walking } = useTravel(TRAIL.length * walked(creation) + (entering ? TO_DOOR : 0), still);
  const past = Math.max(0, up - TRAIL.length);
  const view = up - past;

  const spoken = creation.turns.some((t) => t.reply);
  const made = {
    cloak: spoken,
    clothes: Boolean(creation.settled.class ?? creation.settled.background),
    face: Boolean(creation.name.confirmed),
  };

  return (
    <div aria-hidden style={{ position: "fixed", inset: 0, zIndex: -1, overflow: "hidden", background: walkScene.ground }}>
      <div style={{ position: "absolute", inset: 0, transform: `translate3d(0,${view.toFixed(1)}px,0)`, willChange: "transform" }}>
        <Woods ground={ground} />
        <VoiceSmoke ground={ground} lane={-0.35} tint={scene.smokeBone} from={90} heard />
        <VoiceSmoke ground={ground} lane={0.7} tint={scene.smoke(hue)} from={150} heard={spoken} />
        <svg width={1} height={1} style={{ position: "absolute", left: "50%", top: lead - TRAIL.length - TO_DOOR, overflow: "visible" }}>
          <TavernOutside open={creation.status !== "talking"} />
        </svg>
        {view < vh && (
          <div style={{ position: "absolute", left: "50%", top: lead - 130, width: 164, height: 180, transform: "translateX(-190px) scale(0.8)" }}>
            <Fire motion={!still} />
          </div>
        )}
      </div>
      <svg
        width={1}
        height={1}
        style={{ position: "absolute", left: "50%", top: 0, overflow: "visible", transform: `translate(${trailX(TRAIL, view).toFixed(1)}px,${(lead - past).toFixed(1)}px)`, opacity: 1 - clamp((past - TO_DOOR * 0.75) / (TO_DOOR * 0.25)) }}
      >
        <Pose look={lookOf(id)} made={made} cloak={voiceColor(hue)} edge={placeScene.cutout.me} step={walking ? Math.floor(up / 13) : 0} back={walking || entering} />
      </svg>
    </div>
  );
}

/** The Lantern from the road, drawn around its doorstep. */
function TavernOutside({ open }: { open: boolean }) {
  const { wood, stone, soot, brass } = placeScene;
  const lit = scene.ember;
  return (
    <>
      <defs>
        <radialGradient id="tavern-light">
          <stop offset="0" stopColor={placeScene.glow} stopOpacity={0.5} />
          <stop offset="1" stopColor={placeScene.glow} stopOpacity={0} />
        </radialGradient>
      </defs>
      <ellipse cy={-40} rx={230} ry={170} fill="url(#tavern-light)" />
      <path d="M62 -210H88V-150H62z" fill={stone} />
      <path d="M-122 -108H122V0H-122z" fill={wood.mid} />
      <path d="M-122 -14H122V0H-122z" fill={stone} />
      <path d="M-118 -108V-14M-46 -108V-14M46 -108V-14M118 -108V-14" stroke={wood.dark} strokeWidth={7} />
      <path d="M-146 -100L-104 -190H104L146 -100z" fill={wood.dark} />
      <path d="M-134 -122H134M-124 -145H124M-113 -168H113" stroke={wood.post} strokeWidth={3} />
      {[-82, 82].map((x) => (
        <g key={x} transform={`translate(${x} -78)`}>
          <path d="M-20 0H20V38H-20z" fill={lit} />
          <path d="M0 0V38M-20 19H20" stroke={wood.dark} strokeWidth={4} />
        </g>
      ))}
      <path d="M-27 0V-62q27 -26 54 0V0z" fill={wood.post} />
      <path d="M-21 0V-58q21 -21 42 0V0z" fill={open ? lit : soot} style={{ transition: "fill 700ms ease" }} />
      {!open && <circle cx={13} cy={-28} r={2.5} fill={brass} />}
      <path d="M-52 -108H52V-88H-52z" fill={wood.light} />
      <text y={-93} textAnchor="middle" fontFamily={font.display} fontSize={14} fill={color.ink}>
        {placeTemplate("tavern").name}
      </text>
    </>
  );
}

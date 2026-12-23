import { color, on, pressInto, seal, type Seal } from "@bardcast/brand";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "./Button.js";
import { SealMark } from "./Seal.js";
import { text } from "./text.js";

/** Spokes in one lap of the wax, one every tenth of a second. */
const LAP = 72;
const EVERY_MS = 100;
/** Quieter than this is a room, not a voice, however it's scaled. */
const QUIET = 0.02;
/** Let go sooner than this and it was a tap, so the microphone stays open. */
const HOLD_MS = 500;

/** Wax for somebody who hasn't got a colour here yet. */
const PLAIN = seal("you", { envelope: [] });

/**
 * What their voice has cut so far. It goes round every seven seconds and then
 * cuts over itself, so a long answer stays as crisp as a short one.
 */
export function cut(levels: readonly number[]): number[] {
  const from = Math.max(0, levels.length - LAP);
  const lap = levels.slice(from);
  const loudest = Math.max(QUIET, ...lap);
  const ring = new Array<number>(LAP).fill(0);
  lap.forEach((v, i) => (ring[(from + i) % LAP] = Math.max(0.08, (v / loudest) ** 0.7)));
  return ring;
}

/** The finished one: a short answer is spread around the whole ring. Null if no voice was heard. */
export function finishedCut(levels: readonly number[]): number[] | null {
  if (!levels.some((v) => v > QUIET)) return null;
  const ring = cut(levels);
  return levels.length >= LAP ? ring : ring.map((_, i) => ring[Math.floor((i / LAP) * levels.length)]!);
}

/** How loud the microphone has been, a tenth of a second at a time. Kept after it closes, until the next take. */
export function useLevels(analyser: AnalyserNode | null): number[] {
  const [levels, setLevels] = useState<number[]>([]);
  useEffect(() => {
    if (!analyser) return;
    const heard: number[] = [];
    const samples = new Float32Array(analyser.fftSize);
    const timer = setInterval(() => {
      // A phone can hand it over asleep.
      if (analyser.context.state === "suspended") void (analyser.context as AudioContext).resume().catch(() => undefined);
      analyser.getFloatTimeDomainData(samples);
      heard.push(Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length));
      setLevels([...heard]);
    }, EVERY_MS);
    return () => clearInterval(timer);
  }, [analyser]);
  return levels;
}

/**
 * The microphone: blank wax that takes the shape of what's said into it. Hold
 * it and let go when you're done, or tap to start and tap to stop.
 */
export function WaxKey({
  wax,
  levels,
  recording,
  elapsedMs,
  maxMs,
  label,
  time,
  onStart,
  onStop,
  apart = false,
}: {
  wax: Seal | null;
  levels: readonly number[];
  recording: boolean;
  elapsedMs: number;
  maxMs: number;
  label: string;
  /** How long they've been going, in words. */
  time: ReactNode;
  onStart: () => Promise<void>;
  onStop: () => void;
  /** Bigger, with its words underneath, straight on the woods. */
  apart?: boolean;
}) {
  const [held, setHeld] = useState(false);
  const opening = useRef(false);
  // A click after a pointer has been dealt with. One on its own is a keyboard or a screen reader.
  const pointed = useRef(false);

  function press() {
    if (recording) return onStop();
    // The browser may be asking about the microphone. Once is enough.
    if (opening.current) return;
    opening.current = true;
    void onStart().finally(() => (opening.current = false));
  }

  const size = apart ? 112 : 92;
  const around = 2 * Math.PI * 46;
  return (
    <Button
      look="bare"
      aria-label={recording ? "Stop" : label}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        pointed.current = true;
        setHeld(!recording);
        press();
      }}
      onPointerUp={() => {
        if (held && recording && elapsedMs >= HOLD_MS) onStop();
        setHeld(false);
      }}
      onPointerCancel={() => {
        pointed.current = false;
        setHeld(false);
      }}
      onClick={() => {
        if (!pointed.current) press();
        pointed.current = false;
      }}
      onContextMenu={(e) => e.preventDefault()}
      style={{ display: "flex", alignItems: "center", maxWidth: "100%", ...(apart ? { flexDirection: "column", alignSelf: "center", gap: 4, textAlign: "center", borderRadius: 16, padding: "0 12px 4px", textShadow: "inherit" } : { gap: 14, textAlign: "left", borderRadius: 48, paddingRight: 12 }), touchAction: "none", userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none" }}
    >
      <span style={{ position: "relative", flex: "none", width: size, height: size, display: "grid", placeItems: "center" }}>
        <svg viewBox="0 0 100 100" aria-hidden style={{ position: "absolute", inset: 0, transform: "rotate(-90deg)" }}>
          <circle cx="50" cy="50" r="46" fill="none" stroke={recording ? on.line : color.candle} strokeWidth="4" />
          {recording && <circle cx="50" cy="50" r="46" fill="none" stroke={color.hearth} strokeWidth="4" strokeDasharray={around} strokeDashoffset={around * (1 - Math.min(1, elapsedMs / maxMs))} />}
        </svg>
        <span className="bc-wax" data-pressed={held || recording}>
          <SealMark seal={pressInto(wax ?? PLAIN, recording ? cut(levels) : [])} size={size * 0.8} rotate={-7} />
        </span>
      </span>
      <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
        <span style={{ fontSize: 17, fontWeight: 600 }}>{recording ? time : label}</span>
        <span style={{ ...text.small, ...(apart ? { color: on.text } : {}) }}>{recording ? (held ? "Let go when you're done" : "Tap the wax when you're done") : apart ? "Hold the wax, or tap it" : "Hold the wax while you talk, or tap it"}</span>
      </span>
    </Button>
  );
}

import { Button, card, input, Logo, text } from "@bardcast/app-kit";
import {
  color,
  episodeWaveform,
    ringStain,
  shape,
  splatter,
  waveform,
  type SpeakerSegment,
} from "@bardcast/brand";
import { useMemo, type CSSProperties, type ReactNode } from "react";

/**
 * What the web app draws with, on top of `@bardcast/app-kit` (buttons, pages,
 * fields, dialogs: docs/ui.md): waveforms, dice, stains, and the styles screens
 * reach for most.
 *
 * Loose, not tidy: seals and dice sit a little off, but cards, text and
 * buttons are always straight.
 */

export const styles = {
  ...text,
  /** A sheet of vellum set down on the page. `Sheet` is the same, for a stack of things. */
  card,
  input,
  row: { display: "flex", gap: 12, flexWrap: "wrap" } as CSSProperties,
  chip: { display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, padding: "6px 12px", borderRadius: shape.radius.chip, background: color.feltRaised, color: color.chalk, textShadow: "none" } as CSSProperties,
} as const;

/** Something didn't load. Never shown as an empty state: say so, and offer another go. */
export function LoadFailed({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 rounded-card surface-vellum p-5 shadow-card">
      <p className="type-muted text-on">We couldn't load {what}. Check your connection and try again.</p>
      <Button onClick={onRetry}>Try again</Button>
    </div>
  );
}

/** Signed out, the header is just the logo. Signed in, it's components/TopBar.tsx. */
export function LogoBar() {
  return (
    <header className="mx-auto w-full max-w-phone px-5 py-3">
      <Logo />
    </header>
  );
}

/** A plain bar waveform (a recording, a quote). */
export function Waveform({ seed, bars, step = 5, height, barWidth = 2.5, fill }: { seed: string; bars: number; step?: number; height: number; barWidth?: number; fill: string }) {
  const data = useMemo(() => waveform(seed, bars, step, height), [seed, bars, step, height]);
  const width = (bars - 1) * step + barWidth;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden className="max-w-full flex-none">
      {data.map((b, i) => (
        <rect key={i} x={b.x} y={b.y} width={barWidth} height={b.h} rx={barWidth / 2} fill={fill} />
      ))}
    </svg>
  );
}

/**
 * An episode waveform: each bar tinted by who is speaking at that moment, so you
 * can scrub to your own lines. Played portion is full colour; ahead is 35%.
 */
export function EpisodeWave({
  seed,
  bars,
  step = 5,
  height,
  barWidth = 2.5,
  segments,
  played,
  colorOf,
  onSeek,
}: {
  seed: string;
  bars: number;
  step?: number;
  height: number;
  barWidth?: number;
  segments: readonly SpeakerSegment[];
  played: number;
  colorOf: (speaker: string) => string;
  onSeek?: (fraction: number) => void;
}) {
  const data = useMemo(() => episodeWaveform(seed, bars, step, height, segments, played), [seed, bars, step, height, segments, played]);
  const width = (bars - 1) * step + barWidth;
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      aria-hidden={!onSeek}
      role={onSeek ? "slider" : undefined}
      aria-label={onSeek ? "Episode progress" : undefined}
      aria-valuemin={onSeek ? 0 : undefined}
      aria-valuemax={onSeek ? 100 : undefined}
      aria-valuenow={onSeek ? Math.round(played * 100) : undefined}
      onClick={
        onSeek
          ? (e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              if (rect.width <= 0) return;
              const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              onSeek(frac);
            }
          : undefined
      }
      className={`min-w-0 flex-auto ${onSeek ? "cursor-pointer" : ""}`}
      style={{ maxWidth: width }}
    >
      {data.map((b, i) => (
        <rect key={i} x={b.x} y={b.y} width={barWidth} height={b.h} rx={barWidth / 2} fill={colorOf(b.speaker)} opacity={b.played ? 1 : 0.35} />
      ))}
    </svg>
  );
}

/**
 * A thrown die beside the story beat it decided. Hearth for a failure, chalk
 * for a success, moss for a natural 20. Candle stays reserved for the next action.
 */
export function Die({
  value,
  tone,
  label,
  rotate,
  detail,
  ground = "felt",
}: {
  value: number;
  tone: "fail" | "success" | "crit";
  label: string;
  rotate: number;
  detail?: string;
  /** What it was thrown on. */
  ground?: "felt" | "vellum";
}) {
  const onVellum = ground === "vellum";
  const face =
    tone === "fail" ? "bg-hearth-ink text-chalk" : tone === "crit" ? "bg-moss text-felt" : onVellum ? "bg-felt-line text-chalk" : "bg-chalk text-felt";
  return (
    <span className={`flex flex-none items-center gap-1.5 ${onVellum ? "" : "ml-auto"}`} style={{ transform: `rotate(${rotate}deg)` }} title={detail ?? `${label} ${value}`}>
      <span className={`flex size-7.5 items-center justify-center hex font-mono text-note font-medium ${face}`}>{value}</span>
      <span className={`font-mono text-tick ${onVellum ? "text-ink-dim" : "text-chalk-dim"}`}>{label}</span>
    </span>
  );
}

/** A chapter stop on the trail: a hexagon with a Roman numeral. */
export function Stop({ numeral, state, style }: { numeral: string; state: "told" | "gathering" | "sealed"; style?: CSSProperties }) {
  const tone = { told: "bg-chalk text-felt", gathering: "bg-felt-worn text-chalk", sealed: "bg-felt-raised text-chalk-dim" }[state];
  return (
    <div className={`flex size-11 items-center justify-center hex font-mono text-note font-medium ${tone}`} style={style}>
      {numeral}
    </div>
  );
}

/** The DM's handwriting. Chalk on felt, pencil on vellum. Never more than a line. */
export function HandNote({ children, ground, rotate = -1.5, style }: { children: ReactNode; ground: "felt" | "vellum"; rotate?: number; style?: CSSProperties }) {
  return (
    <span className={`inline-block font-hand text-hand ${ground === "felt" ? "text-chalk" : "text-pencil"}`} style={{ transform: `rotate(${rotate}deg)`, ...style }}>
      {children}
    </span>
  );
}

/** A small status dot (ready / learning / needs voice). */
export function Dot({ tone, size = 7 }: { tone: string; size?: number }) {
  return <span className="flex-none rounded-full" style={{ width: size, height: size, background: tone }} />;
}

/**
 * A ring left by a mug (ale, on felt) or a cup (tea, on vellum). One stain per
 * screen at most, and never under text.
 */
export function RingStain({ seed, tone, style }: { seed: string; tone: "ale" | "tea"; style: CSSProperties }) {
  const strokes = useMemo(() => ringStain(seed, tone === "ale" ? 34 : 36), [seed, tone]);
  return (
    <svg viewBox="0 0 100 100" aria-hidden className={`pointer-events-none absolute ${tone === "tea" ? "mix-blend-multiply" : ""}`} style={style}>
      {strokes.map((s, i) => (
        <path key={i} d={s.d} stroke={tone === "ale" ? color.ale : color.tea} strokeWidth={s.width} opacity={s.opacity} fill="none" strokeLinecap="round" />
      ))}
    </svg>
  );
}

/** Blood, where the story turns dangerous. */
export function SplatterStain({ seed, style }: { seed: string; style: CSSProperties }) {
  const s = useMemo(() => splatter(seed), [seed]);
  return (
    <svg viewBox="0 0 100 100" aria-hidden className="pointer-events-none absolute opacity-60" style={style}>
      <path d={s.main} fill={color.blood} />
      {s.drops.map((d, i) => (
        <circle key={i} cx={d.cx} cy={d.cy} r={d.r} fill={color.blood} />
      ))}
    </svg>
  );
}

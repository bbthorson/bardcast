import { color, font, seal as pressSeal, SEAL_GLINT, SEAL_PRESS_R, shadow as shadows, wash, type Seal } from "@bardcast/brand";
import { useMemo, type CSSProperties } from "react";

/** Stroke weights that read the same at every seal size. */
function sealStroke(size: number): number {
  return 0.75 + 70 / size;
}

/**
 * A voice seal: wax in the player's voice colour (bone for the DM and the logo),
 * the imprint facing in. Pass a pre-pressed `seal` or a `seed` + options.
 */
export function SealMark({
  seal,
  size,
  rotate = 0,
  shadow = shadows.mark,
  style,
  label,
}: {
  seal: Seal;
  size: number;
  rotate?: number;
  shadow?: string;
  style?: CSSProperties;
  label?: string;
}) {
  const sw = sealStroke(size);
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={{ flex: "none", overflow: "visible", filter: `drop-shadow(${shadow})`, transform: rotate ? `rotate(${rotate}deg)` : undefined, ...style }}
    >
      <path d={seal.blob} fill={seal.wax} />
      <circle cx="50" cy="50" r={SEAL_PRESS_R} fill={seal.press} />
      <circle cx="50" cy="50" r={SEAL_PRESS_R} fill="none" stroke={seal.deep} strokeWidth={sw} />
      <path d={seal.spokes} stroke={seal.deep} strokeWidth={sw * 1.15} strokeLinecap="round" fill="none" />
      <path d={SEAL_GLINT} stroke={wash.glint} strokeWidth={sw} strokeLinecap="round" fill="none" />
    </svg>
  );
}

/** The logo: a small bone seal, tilted slightly, beside the lowercase wordmark. */
export function Logo() {
  const logo = useMemo(() => pressSeal("bardcast", { bone: true, bars: 24 }), []);
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 8, color: color.chalk }}>
      <SealMark seal={logo} size={30} rotate={-8} />
      <span style={{ fontFamily: font.display, fontSize: 21 }}>bardcast</span>
    </span>
  );
}

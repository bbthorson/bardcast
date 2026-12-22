import { color, font, on, shape, wash } from "@bardcast/brand";
import type { CSSProperties } from "react";

/** Any button, before it has a size or a colour. */
export const button: CSSProperties = {
  border: "none",
  fontFamily: font.ui,
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 10,
  textShadow: "none",
};
const big: CSSProperties = { ...button, height: 56, padding: "0 32px", fontSize: 17, clipPath: shape.bevel(16) };
const small: CSSProperties = { ...button, height: 44, padding: "0 22px", fontSize: 15, clipPath: shape.bevel(13) };
const tiny: CSSProperties = { ...button, height: 36, padding: "0 16px", fontSize: 14, clipPath: shape.bevel(10) };

/** The buttons, the same in every app. */
export const buttons = {
  // They are the side of a d6. `candle` is the one next action per screen;
  // `secondary` is the felt alternative; `quiet` and `danger` are 44px.
  candle: { ...big, background: color.candle, color: color.felt, fontWeight: 600 },
  secondary: { ...big, background: color.feltLine, color: color.chalk, fontWeight: 500 },
  compact: { ...small, background: color.feltLine, color: color.chalk, fontWeight: 500 },
  quiet: { ...small, background: "transparent", color: on.dim, textShadow: "inherit" },
  danger: { ...small, background: wash.hearth, color: on.bad },
  disabled: { background: color.feltLine, color: color.chalkDim, cursor: "not-allowed", fontWeight: 400 },
  /** One of several beside a thing in a list; `tinyQuiet` for all but the first. */
  tiny: { ...tiny, background: color.feltLine, color: color.chalk, fontWeight: 500 },
  tinyQuiet: { ...tiny, padding: "0 10px", clipPath: "none", background: "transparent", color: on.dim, textShadow: "inherit" },
} satisfies Record<string, CSSProperties>;

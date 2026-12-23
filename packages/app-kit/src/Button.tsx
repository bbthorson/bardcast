import { color, font, on, shape, wash } from "@bardcast/brand";
import type { ComponentProps, CSSProperties, ReactNode } from "react";

const base: CSSProperties = {
  border: "none",
  boxSizing: "border-box",
  fontFamily: font.ui,
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 10,
  textShadow: "none",
  textDecoration: "none",
};
const big: CSSProperties = { ...base, height: 56, padding: "0 32px", fontSize: 17, clipPath: shape.bevel(16) };
const small: CSSProperties = { ...base, height: 44, padding: "0 22px", fontSize: 15, clipPath: shape.bevel(13) };
const tiny: CSSProperties = { ...base, height: 36, padding: "0 16px", fontSize: 14, clipPath: shape.bevel(10) };
/** No shape of its own, so its words are in whatever reads on the surface under it. */
const bare: CSSProperties = { background: "transparent", border: "none", padding: 0, margin: 0, color: "inherit", font: "inherit", textAlign: "inherit", textDecoration: "none", cursor: "pointer" };

/**
 * Every look a button has (docs/ui.md says when to use which). The filled ones
 * are the side of a d6. Exported for the contrast test; screens use `Button`.
 */
export const looks = {
  /** The one next action on a screen. */
  candle: { ...big, background: color.candle, color: color.felt, fontWeight: 600 },
  /** The candle where there's only room for a small one. */
  candleSmall: { ...small, background: color.candle, color: color.felt, fontWeight: 600 },
  /** The same size, beside or instead of the candle. */
  secondary: { ...big, background: color.feltLine, color: color.chalk, fontWeight: 500 },
  /** Any other button on a sheet. */
  compact: { ...small, background: color.feltLine, color: color.chalk, fontWeight: 500 },
  /** Any other button straight on the woods, where a felt one is lost among the trees. */
  paper: { ...small, background: color.vellum, color: color.ink, fontWeight: 500 },
  /** Words only: cancel, not now. */
  quiet: { ...small, background: "transparent", color: on.dim, textShadow: "inherit" },
  danger: { ...small, background: wash.hearth, color: on.bad },
  /** Stops a recording. */
  recording: { ...big, background: color.hearthInk, color: color.chalk, fontWeight: 600 },
  /** One of several beside a thing in a list; `tinyQuiet` for all but the first. */
  tiny: { ...tiny, background: color.feltLine, color: color.chalk, fontWeight: 500 },
  tinyQuiet: { ...tiny, padding: "0 10px", clipPath: "none", background: "transparent", color: on.dim, textShadow: "inherit" },
  /** Underlined words, in a sentence or on their own. */
  link: { ...bare, color: on.text, textDecoration: "underline", textUnderlineOffset: 3 },
  /** A 44px square for a drawing or a ×. Give it an `aria-label`. */
  icon: { ...bare, flex: "none", width: 44, height: 44, display: "inline-flex", alignItems: "center", justifyContent: "center", color: on.text },
  /** Something that can be pressed but doesn't look like a button: a row, a card, a marker. */
  bare,
} satisfies Record<string, CSSProperties>;

export type ButtonLook = keyof typeof looks;

const filled: ReadonlySet<ButtonLook> = new Set(["candle", "candleSmall", "secondary", "compact", "paper", "tiny", "recording"]);
const cantPress = (look: ButtonLook): CSSProperties => ({
  cursor: "not-allowed",
  ...(filled.has(look) ? { background: color.feltLine, color: color.chalkDim } : look === "bare" ? {} : { opacity: 0.6 }),
});

type Own = { look?: ButtonLook; style?: CSSProperties | undefined; children?: ReactNode };
type Does = Own & { href?: undefined } & Omit<ComponentProps<"button">, keyof Own>;
type Goes = Own & { href: string } & Omit<ComponentProps<"a">, keyof Own | "href">;

/**
 * Anything you press. With `href` it goes somewhere and is a real link (it can
 * be opened in a new tab, and says where it leads); without, it does something
 * and is a button that never submits a form unless told to.
 */
export function Button(props: Does | Goes) {
  if (props.href !== undefined) {
    const { look = "compact", style, ...rest } = props;
    return <a {...rest} style={{ ...looks[look], ...style }} />;
  }
  const { look = "compact", style, href: _, type = "button", ...rest } = props;
  return <button {...rest} type={type} style={{ ...looks[look], ...style, ...(rest.disabled ? cantPress(look) : null) }} />;
}

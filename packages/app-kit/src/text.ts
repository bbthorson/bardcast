import { font, on } from "@bardcast/brand";
import type { CSSProperties } from "react";

/** The type scale for screens still using inline styles. In a class it's `type-h2` and so on (base.css). */
export const text = {
  eyebrow: { fontFamily: font.mono, fontWeight: 400, fontSize: 12, letterSpacing: "0.1em", textTransform: "uppercase", color: on.dim, margin: 0 },
  h1: { fontFamily: font.display, fontWeight: 400, fontSize: 36, lineHeight: 1.08, margin: 0, textWrap: "pretty", overflowWrap: "anywhere" },
  h2: { fontFamily: font.display, fontWeight: 400, fontSize: 22, lineHeight: 1.2, margin: 0 },
  h3: { fontFamily: font.display, fontWeight: 400, fontSize: 19, lineHeight: 1.25, margin: 0 },
  lede: { fontSize: 17, lineHeight: 1.5, color: on.dim, margin: 0, textWrap: "pretty" },
  muted: { fontSize: 15, lineHeight: 1.45, color: on.dim, margin: 0 },
  /** The small print under or beside something. */
  small: { fontSize: 14, lineHeight: 1.45, color: on.dim, margin: 0 },
  meta: { fontFamily: font.mono, fontSize: 12, color: on.dim, margin: 0 },
  label: { display: "block", fontSize: 14, color: on.dim, margin: 0 },
} satisfies Record<string, CSSProperties>;

import { card, input as field, text } from "@bardcast/app-kit";
import { color, font, on, shadow, shape, texture } from "@bardcast/brand";
import type { CSSProperties } from "react";

/** The console is denser than the rest of the app: fields are a button tall. */
const input: CSSProperties = { ...field, height: 44, padding: "0 12px", fontSize: 15 };

/** What the DM console draws with, on top of `@bardcast/app-kit` (docs/ui.md). A section of it is a `Panel`. */
export const styles = {
  ...text,
  row: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 10 },
  /** What just happened. Stays in sight, as the thing that caused it may be far down the page. */
  statusBar: { ...texture.felt, border: `1px solid ${color.feltWorn}`, position: "sticky", top: 12, zIndex: 2, boxShadow: shadow.sheet, borderRadius: shape.radius.card, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "6px 8px 6px 16px", marginTop: 20, fontSize: 15 },
  grid: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(250px, 100%), 1fr))", gap: 14 },
  panel: { ...card, marginTop: 24, padding: "clamp(16px, 3vw, 24px)" },
  /** Set into a panel: a card, a question, a chapter. */
  well: { background: on.well, border: `1px solid ${on.line}`, borderRadius: shape.radius.card, padding: 16, boxSizing: "border-box" },
  tag: { flex: "none", fontFamily: font.mono, fontSize: 12, padding: "2px 7px", borderRadius: shape.radius.chip, background: on.line, color: on.text },
  form: { display: "flex", flexDirection: "column", gap: 16 },
  formRow: { display: "flex", gap: 16, flexWrap: "wrap" },
  input,
  textarea: { ...input, height: "auto", padding: "10px 12px", resize: "vertical", lineHeight: 1.4 },
} satisfies Record<string, CSSProperties>;

import { buttons } from "@bardcast/app-kit";
import { color, font, ground, on, shadow, shape, texture } from "@bardcast/brand";
import type { CSSProperties } from "react";

/** Set into a sheet: a card, a question, a chapter. */
const well: CSSProperties = { background: on.well, border: `1px solid ${on.line}`, borderRadius: shape.radius.card, padding: 16, boxSizing: "border-box" };
const field: CSSProperties = {
  boxSizing: "border-box",
  minHeight: 44,
  maxWidth: "100%",
  padding: "10px 12px",
  borderRadius: shape.radius.well,
  border: `1px solid ${on.line}`,
  background: on.well,
  color: on.text,
  fontFamily: font.ui,
  fontSize: 15,
};

export const styles = {
  main: { minHeight: "100dvh", color: color.chalk, fontFamily: font.ui, position: "relative", isolation: "isolate", overflowX: "clip" },
  /** Words straight on the woods get a shadow; a sheet takes it off again. */
  page: { maxWidth: 960, margin: "0 auto", padding: "12px 20px 72px", textShadow: shadow.text },
  topBar: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, minHeight: 44 },
  header: { display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 16, marginTop: 20 },
  eyebrow: { fontFamily: font.mono, fontSize: 12, letterSpacing: "0.1em", textTransform: "uppercase", color: on.dim, display: "block" },
  h1: { fontFamily: font.display, fontWeight: 400, fontSize: 36, lineHeight: 1.08, margin: "8px 0", textWrap: "pretty" },
  h2: { fontFamily: font.display, fontWeight: 400, fontSize: 24, lineHeight: 1.2, margin: "0 0 6px" },
  h3: { fontFamily: font.display, fontWeight: 400, fontSize: 19, lineHeight: 1.25, margin: 0 },
  row: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 10 },
  /** A sheet of vellum on the woods: one job each. */
  section: { ...texture.vellum, ...ground.vellum, boxShadow: shadow.card, borderRadius: shape.radius.card, marginTop: 24, padding: "clamp(16px, 3vw, 24px)" },
  sectionHeader: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 16, marginBottom: 20 },
  muted: { color: on.dim, fontSize: 15, lineHeight: 1.45 },
  /** What just happened. Stays in sight, as the thing that caused it may be far down the page. */
  statusBar: { ...texture.felt, border: `1px solid ${color.feltWorn}`, position: "sticky", top: 12, zIndex: 2, boxShadow: shadow.sheet, borderRadius: shape.radius.card, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "6px 8px 6px 16px", marginTop: 20, fontSize: 15 },
  grid: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(250px, 100%), 1fr))", gap: 14 },
  card: well,
  axisHead: { display: "flex", justifyContent: "space-between", gap: 8, fontSize: 14, marginBottom: 4 },
  track: { height: 4, background: on.line, borderRadius: 2, overflow: "hidden" },
  fill: { height: "100%", background: on.good },
  candleBtn: buttons.candle,
  candleBtnDisabled: buttons.disabled,
  btnSecondary: buttons.compact,
  btnSmall: buttons.tiny,
  btnQuiet: buttons.tinyQuiet,
  suggestionList: { display: "flex", flexDirection: "column", gap: 10, marginTop: 8 },
  suggestionCard: { ...well, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 },
  tag: { flex: "none", fontFamily: font.mono, fontSize: 12, padding: "2px 7px", borderRadius: shape.radius.chip, background: on.line, color: on.text },
  label: { fontSize: 14, color: on.dim },
  composerForm: { display: "flex", flexDirection: "column", gap: 16, marginTop: 20 },
  formRow: { display: "flex", gap: 16, flexWrap: "wrap" },
  input: field,
  select: field,
  textarea: { ...field, resize: "vertical", lineHeight: 1.4 },
  promptItem: well,
  chapterCard: well,
  scriptBox: { marginTop: 8, padding: "12px 0 0", borderTop: `1px solid ${on.line}`, maxHeight: 240, overflowY: "auto", fontSize: 15, lineHeight: 1.45 },
} satisfies Record<string, CSSProperties>;

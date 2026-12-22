import { color, font, ground, on, shadow as shadows, shape, texture } from "@bardcast/brand";
import type { CSSProperties, ReactNode } from "react";
import { button } from "./buttons.js";

/** The whole page. */
export const shell: CSSProperties = {
  minHeight: "100dvh",
  ...texture.felt,
  color: color.chalk,
  fontFamily: font.ui,
  display: "flex",
  flexDirection: "column",
  // Stains and hero seals are positioned against the page column.
  position: "relative",
  // `clip`, not `hidden`: a phone still scrolls the page itself.
  overflowX: "clip",
  // Keeps the woods (components/Backdrop.tsx) behind the page and in front of the felt.
  isolation: "isolate",
};

/** A sheet of vellum set down on the page. `Sheet` is the same, for a stack of things. */
export const card: CSSProperties = { ...texture.vellum, ...ground.vellum, borderRadius: shape.radius.card, boxShadow: shadows.card, padding: 20 };

export const input: CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  height: 52,
  padding: "0 16px",
  fontSize: 17,
  fontFamily: font.ui,
  background: on.well,
  color: on.text,
  border: `1px solid ${on.line}`,
  borderRadius: shape.radius.well,
};

/** Something handed to you to read or act on: a sheet of vellum, lying straight. */
export function Sheet({ style, children }: { style?: CSSProperties; children: ReactNode }) {
  return <article style={{ ...card, boxShadow: shadows.sheet, position: "relative", display: "flex", flexDirection: "column", gap: 16, ...style }}>{children}</article>;
}

/** Play/record keys are hexagons — a die set down on the table. */
export function HexKey({
  size,
  background,
  children,
  onClick,
  label,
  style,
}: {
  size: number;
  background: string;
  children: ReactNode;
  onClick?: () => void;
  label: string;
  style?: CSSProperties;
}) {
  return (
    <button
      aria-label={label}
      onClick={onClick}
      style={{ ...button, flex: "none", width: size, height: size, padding: 0, background, clipPath: shape.hex, ...style }}
    >
      {children}
    </button>
  );
}

/** The play glyph, sized to its key. */
export function PlayGlyph({ size, fill }: { size: number; fill: string }) {
  const h = Math.round(size * 0.29);
  return <span style={{ width: 0, height: 0, borderLeft: `${Math.round(size * 0.27)}px solid ${fill}`, borderTop: `${h / 2}px solid transparent`, borderBottom: `${h / 2}px solid transparent`, marginLeft: Math.round(size * 0.08) }} />;
}

import { font, ground, on, shadow as shadows, shape, texture } from "@bardcast/brand";
import type { CSSProperties, ReactNode } from "react";
import { Button } from "./Button.js";

/** The whole page. */
export const shell = [
  "surface-felt flex min-h-dvh flex-col font-ui text-chalk",
  // Stains and hero seals are positioned against the page column.
  "relative",
  // `clip`, not `hidden`: a phone still scrolls the page itself.
  "overflow-x-clip",
  // Keeps the woods (components/Backdrop.tsx) behind the page and in front of the felt.
  "isolate",
].join(" ");

/** A sheet of vellum set down on the page. `Sheet` is the same, for a stack of things. For screens still using inline styles. */
export const card: CSSProperties = { ...texture.vellum, ...ground.vellum, borderRadius: shape.radius.card, boxShadow: shadows.card, padding: 20 };

/** For screens still using inline styles. In a class it's `field` (base.css). */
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
  return <article className="relative flex flex-col gap-4 rounded-card surface-vellum p-5 shadow-sheet" style={style}>{children}</article>;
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
    <Button look="icon" aria-label={label} onClick={onClick} className="hex text-chalk" style={{ width: size, height: size, background, ...style }}>
      {children}
    </Button>
  );
}

/** The play glyph, sized to its key. */
export function PlayGlyph({ size, fill }: { size: number; fill: string }) {
  const h = Math.round(size * 0.29);
  return <span className="size-0" style={{ borderLeft: `${Math.round(size * 0.27)}px solid ${fill}`, borderTop: `${h / 2}px solid transparent`, borderBottom: `${h / 2}px solid transparent`, marginLeft: Math.round(size * 0.08) }} />;
}

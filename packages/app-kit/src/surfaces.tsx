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

/** Something handed to you to read or act on: a sheet of vellum, lying straight. */
export function Sheet({ className = "", children }: { className?: string; children: ReactNode }) {
  return <article className={`sheet ${className}`}>{children}</article>;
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
    <Button look="icon" aria-label={label} onClick={onClick} className="text-chalk hex" style={{ width: size, height: size, background, ...style }}>
      {children}
    </Button>
  );
}

/** The play glyph, sized to its key. */
export function PlayGlyph({ size, fill }: { size: number; fill: string }) {
  const h = Math.round(size * 0.29);
  return <span className="size-0" style={{ borderLeft: `${Math.round(size * 0.27)}px solid ${fill}`, borderTop: `${h / 2}px solid transparent`, borderBottom: `${h / 2}px solid transparent`, marginLeft: Math.round(size * 0.08) }} />;
}

import { on, shadow } from "@bardcast/brand";
import type { CSSProperties, ReactNode } from "react";
import { Button } from "./Button.js";
import { text } from "./text.js";

/** How wide a page's column is: a phone, something long to read, or the DM's console. */
export const pageWidth = { phone: 520, reading: 640, console: 960 } as const;

/** The column every page is set in: a 24px gutter, and words that read straight on the woods. */
export function Page({
  width = "phone",
  back,
  aside,
  eyebrow,
  title,
  lede,
  style,
  children,
}: {
  width?: keyof typeof pageWidth;
  /** Go back to where they came from. */
  back?: (() => void) | undefined;
  /** Opposite the way back. */
  aside?: ReactNode;
  /** Where this is, over the title. */
  eyebrow?: ReactNode;
  title?: ReactNode;
  lede?: ReactNode;
  style?: CSSProperties;
  children?: ReactNode;
}) {
  return (
    <div style={{ width: "100%", maxWidth: pageWidth[width], margin: "0 auto", padding: "12px 24px 48px", boxSizing: "border-box", position: "relative", textShadow: shadow.text, ...style }}>
      {(back || aside) && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 12 }}>
          {back ? (
            <Button look="quiet" style={{ padding: "0 10px", marginLeft: -10, clipPath: "none" }} onClick={back}>
              ‹ Back
            </Button>
          ) : (
            <span />
          )}
          {aside}
        </div>
      )}
      {title && (
        <header style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 20 }}>
          {eyebrow && <p style={text.eyebrow}>{eyebrow}</p>}
          <h1 style={text.h1}>{title}</h1>
          {lede && <p style={text.lede}>{lede}</p>}
        </header>
      )}
      {children}
    </div>
  );
}

/** A small heading and what's under it, on the woods or on a sheet. */
export function Section({ title, aside, gap = 10, style, children }: { title: ReactNode; aside?: ReactNode; gap?: number; style?: CSSProperties; children: ReactNode }) {
  return (
    <section style={{ display: "flex", flexDirection: "column", gap, position: "relative", ...style }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, marginBottom: Math.max(0, 10 - gap) }}>
        <h2 style={text.eyebrow}>{title}</h2>
        {aside && <span style={text.meta}>{aside}</span>}
      </div>
      {children}
    </section>
  );
}

/** Something somebody can open: a title, a line about it, and an arrow. The whole row is the link. */
export function RowLink({ href, title, note, more }: { href: string; title: ReactNode; note?: ReactNode; /** Words beside the arrow. */ more?: string }) {
  return (
    <Button look="bare" href={href} style={{ display: "flex", alignItems: "center", gap: 14, width: "100%", minHeight: 44 }}>
      <RowText title={title} note={note} />
      <span style={{ color: on.dim }}>{more ? `${more} ›` : <span aria-hidden>›</span>}</span>
    </Button>
  );
}

/** The words of a row, for one that isn't a link. */
export function RowText({ title, note }: { title: ReactNode; note?: ReactNode }) {
  return (
    <span style={{ flex: 1, minWidth: 0 }}>
      <span style={{ ...text.h3, display: "block", overflowWrap: "anywhere" }}>{title}</span>
      {note && <span style={{ ...text.meta, display: "flex", alignItems: "center", gap: 8, marginTop: 2 }}>{note}</span>}
    </span>
  );
}

import type { CSSProperties, ReactNode } from "react";
import { Button } from "./Button.js";

/** How wide a page's column is: a phone, something long to read, or the DM's console. */
export const pageWidth = { phone: 520, reading: 640, console: 960 } as const;
const widths = { phone: "max-w-phone", reading: "max-w-reading", console: "max-w-console" } satisfies Record<keyof typeof pageWidth, string>;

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
    <div className={`relative mx-auto w-full px-6 pt-3 pb-12 text-shadow-woods ${widths[width]}`} style={style}>
      {(back || aside) && (
        <div className="mb-3 flex items-center justify-between gap-3">
          {back ? (
            <Button look="quiet" className="-ml-2.5 [clip-path:none] px-2.5" onClick={back}>
              ‹ Back
            </Button>
          ) : (
            <span />
          )}
          {aside}
        </div>
      )}
      {title && (
        <header className="mb-5 flex flex-col gap-2">
          {eyebrow && <p className="type-eyebrow">{eyebrow}</p>}
          <h1 className="type-h1">{title}</h1>
          {lede && <p className="type-lede">{lede}</p>}
        </header>
      )}
      {children}
    </div>
  );
}

/** A small heading and what's under it, on the woods or on a sheet. */
export function Section({ title, aside, gap = 10, style, children }: { title: ReactNode; aside?: ReactNode; gap?: number; style?: CSSProperties; children: ReactNode }) {
  return (
    <section className="relative flex flex-col" style={{ gap, ...style }}>
      <div className="flex items-baseline justify-between gap-3" style={{ marginBottom: Math.max(0, 10 - gap) }}>
        <h2 className="type-eyebrow">{title}</h2>
        {aside && <span className="type-meta">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

/** Something somebody can open: a title, a line about it, and an arrow. The whole row is the link. */
export function RowLink({ href, title, note, more }: { href: string; title: ReactNode; note?: ReactNode; /** Words beside the arrow. */ more?: string }) {
  return (
    <Button look="bare" href={href} className="flex min-h-11 w-full items-center gap-3.5">
      <RowText title={title} note={note} />
      <span className="text-on-dim">{more ? `${more} ›` : <span aria-hidden>›</span>}</span>
    </Button>
  );
}

/** The words of a row, for one that isn't a link. */
export function RowText({ title, note }: { title: ReactNode; note?: ReactNode }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="block type-h3 wrap-anywhere">{title}</span>
      {note && <span className="mt-0.5 flex items-center gap-2 type-meta">{note}</span>}
    </span>
  );
}

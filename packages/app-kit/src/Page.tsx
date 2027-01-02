import type { ReactNode } from "react";
import { Button } from "./Button.js";

/** How wide a page's column is: a phone, something long to read, or the DM's console. */
export const pageWidth = { phone: 520, reading: 640, console: 960 } as const;
const widths = { phone: "max-w-phone", reading: "max-w-reading", console: "max-w-console" } satisfies Record<keyof typeof pageWidth, string>;

/** The column every page is set in: a 24px gutter, and words that read straight on what's behind. */
export function Page({
  width = "phone",
  back,
  aside,
  eyebrow,
  title,
  lede,
  className = "",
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
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={`page ${widths[width]} ${className}`}>
      {(back || aside) && (
        <div className="mb-3 flex items-center justify-between gap-3">
          {back ? (
            <Button look="quiet" className="-ml-2.5 px-2.5 [clip-path:none]" onClick={back}>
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

/** A small heading and what's under it, on the page or on a sheet. */
export function Section({ title, aside, gap = 10, className = "", children }: { title: ReactNode; aside?: ReactNode; gap?: number; className?: string; children: ReactNode }) {
  return (
    <section className={`section ${className}`} style={{ gap }}>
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
      <span className="type-h3 block wrap-anywhere">{title}</span>
      {note && <span className="type-meta mt-0.5 flex items-center gap-2">{note}</span>}
    </span>
  );
}

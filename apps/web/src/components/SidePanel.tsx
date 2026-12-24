import { Button, Dialog } from "@bardcast/app-kit";
import { shadow, tornSide } from "@bardcast/brand";
import type { CSSProperties, ReactNode } from "react";
import { HandNote } from "../ui.js";

/**
 * A log on parchment, slid in from the side its button is on: where you are on
 * the left, who you are on the right. Following any link in it closes it.
 */
export function SidePanel({ side, label, heading, onClose, children }: { side: "left" | "right"; label: string; heading: ReactNode; onClose: () => void; children: ReactNode }) {
  const left = side === "left";
  // Room for the torn edge, which faces the page.
  return (
    <Dialog
      label={label}
      className={`bc-menu fixed inset-y-0 m-0 h-dvh max-h-none w-drawer surface-vellum font-ui ${left ? "right-auto left-0" : "right-0 left-auto"}`}
      onClose={onClose}
      style={{ "--bc-menu-from": left ? "-100%" : "100%", clipPath: tornSide(label, left ? "right" : "left") } as CSSProperties}
    >
      <nav
        aria-label={label}
        onClick={(e) => {
          if (e.target instanceof Element && e.target.closest("a")) onClose();
        }}
        className={`flex min-h-full flex-col pt-3 pb-[calc(--spacing(5)+env(safe-area-inset-bottom))] ${left ? "pr-6.5 pl-3" : "pr-3 pl-6.5"}`}
      >
        <div className="flex items-center justify-between gap-2 pt-0 pr-0 pb-3 pl-3">
          {heading}
          <Button look="quiet" className="flex-none px-2.5 py-0 [clip-path:none]" onClick={onClose}>
            Close
          </Button>
        </div>
        {children}
      </nav>
    </Dialog>
  );
}

/** A line in the log: somewhere to go, and how it stands. */
export function Entry({ on: here = false, title, note, hand, badge, href }: { on?: boolean; title: string; note?: ReactNode; /** Pencilled underneath: a few words. */ hand?: string | undefined; badge?: ReactNode; href: string }) {
  return (
    <Button
      look="bare"
      href={href}
      aria-current={here ? "page" : undefined}
      className={`flex min-h-15 items-center gap-3 border-b border-b-on-line px-3 py-2.5 text-on ${here ? "bg-on-well" : "bg-transparent"}`}
    >
      <span className="min-w-0 flex-1">
        <span className="block font-display text-name leading-[1.2] wrap-anywhere">{title}</span>
        {note && <span className="block text-note leading-[1.4] text-on-dim">{note}</span>}
        {hand && <HandNote ground="vellum">{hand}</HandNote>}
      </span>
      {badge}
    </Button>
  );
}

export function MenuIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden className="text-chalk" style={{ filter: `drop-shadow(${shadow.mark})` }}>
      <path d="M4 7h16M4 12h11M4 17h16" />
    </svg>
  );
}

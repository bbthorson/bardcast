import { Button, Dialog } from "@bardcast/app-kit";
import { color, font, ground, on, shadow, texture, tornSide } from "@bardcast/brand";
import type { CSSProperties, ReactNode } from "react";
import { HandNote } from "../ui.js";

/**
 * A log on parchment, slid in from the side its button is on: where you are on
 * the left, who you are on the right. Following any link in it closes it.
 */
export function SidePanel({ side, label, heading, onClose, children }: { side: "left" | "right"; label: string; heading: ReactNode; onClose: () => void; children: ReactNode }) {
  const left = side === "left";
  // Room for the torn edge, which faces the page.
  const pad = left ? "12px 26px 0 12px" : "12px 12px 0 26px";
  return (
    <Dialog
      label={label}
      className="bc-menu"
      onClose={onClose}
      style={
        {
          "--bc-menu-from": left ? "-100%" : "100%",
          position: "fixed",
          inset: left ? "0 auto 0 0" : "0 0 0 auto",
          margin: 0,
          width: "min(336px, 90vw)",
          height: "100dvh",
          maxHeight: "none",
          ...texture.vellum,
          ...ground.vellum,
          fontFamily: font.ui,
          clipPath: tornSide(label, left ? "right" : "left"),
        } as CSSProperties
      }
    >
      <nav
        aria-label={label}
        onClick={(e) => {
          if (e.target instanceof Element && e.target.closest("a")) onClose();
        }}
        style={{ display: "flex", flexDirection: "column", minHeight: "100%", boxSizing: "border-box", padding: pad, paddingBottom: "calc(20px + env(safe-area-inset-bottom))" }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "0 0 12px 12px" }}>
          {heading}
          <Button look="quiet" style={{ flex: "none", padding: "0 10px", clipPath: "none" }} onClick={onClose}>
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
      style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 60, boxSizing: "border-box", padding: "10px 12px", borderBottom: `1px solid ${on.line}`, background: here ? on.well : "transparent", color: on.text }}
    >
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", fontFamily: font.display, fontSize: 19, lineHeight: 1.2, overflowWrap: "anywhere" }}>{title}</span>
        {note && <span style={{ display: "block", fontSize: 13, lineHeight: 1.4, color: on.dim }}>{note}</span>}
        {hand && <HandNote ground="vellum">{hand}</HandNote>}
      </span>
      {badge}
    </Button>
  );
}

export function MenuIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden style={{ filter: `drop-shadow(${shadow.mark})`, color: color.chalk }}>
      <path d="M4 7h16M4 12h11M4 17h16" />
    </svg>
  );
}

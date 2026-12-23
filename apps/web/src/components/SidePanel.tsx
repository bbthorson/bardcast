import { Button, Dialog, Logo } from "@bardcast/app-kit";
import { color, font, shadow, texture } from "@bardcast/brand";
import type { ReactNode } from "react";

/** What slides in from the left. Following any link in it closes it. */
export function SidePanel({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return (
    <Dialog
      label="Menu"
      className="bc-menu"
      onClose={onClose}
      style={{ position: "fixed", inset: "0 auto 0 0", margin: 0, width: "min(320px, 86vw)", height: "100dvh", maxHeight: "none", ...texture.felt, color: color.chalk, fontFamily: font.ui, boxShadow: shadow.sheet }}
    >
      <nav
        aria-label="Main"
        onClick={(e) => {
          if (e.target instanceof Element && e.target.closest("a")) onClose();
        }}
        style={{ display: "flex", flexDirection: "column", gap: 4, minHeight: "100%", boxSizing: "border-box", padding: "12px 12px calc(20px + env(safe-area-inset-bottom))" }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 0 12px 8px" }}>
          <Logo />
          <Button look="quiet" style={{ padding: "0 10px", clipPath: "none" }} onClick={onClose}>
            Close
          </Button>
        </div>
        {children}
      </nav>
    </Dialog>
  );
}

export function MenuIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden style={{ filter: `drop-shadow(${shadow.mark})` }}>
      <path d="M4 7h16M4 12h11M4 17h16" />
    </svg>
  );
}

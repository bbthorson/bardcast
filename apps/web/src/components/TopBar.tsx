import { Logo, SealMark } from "@bardcast/app-kit";
import { color, shadow, type Seal } from "@bardcast/brand";
import type { CSSProperties, ReactNode } from "react";
import { Badge } from "./SideMenu.js";

const key: CSSProperties = { position: "relative", display: "flex", alignItems: "center", justifyContent: "center", width: 44, height: 44, padding: 0, background: "transparent", border: "none", color: color.chalk, cursor: "pointer" };

/** Signed in, this is all there is to steer by: the menu on the left, home, and you on the right. */
export function TopBar({ wide = false, pending, youSeal, onYou, onMenu, onHome, onYouPage, note }: { /** As wide as the DM console under it. */ wide?: boolean; /** Things waiting in Up next. */ pending: number; youSeal: Seal; onYou: boolean; onMenu: () => void; onHome: () => void; onYouPage: () => void; note?: ReactNode }) {
  return (
    <header style={{ position: "relative", zIndex: 1, display: "flex", alignItems: "center", gap: 6, padding: "8px 14px", width: "100%", maxWidth: wide ? 960 : 520, margin: "0 auto", boxSizing: "border-box" }}>
      <button style={key} aria-label={pending > 0 ? `Menu, ${pending} waiting` : "Menu"} aria-haspopup="dialog" onClick={onMenu}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden style={{ filter: `drop-shadow(${shadow.mark})` }}>
          <path d="M4 7h16M4 12h11M4 17h16" />
        </svg>
        {pending > 0 && <Badge style={{ position: "absolute", top: 2, right: 0 }}>{pending}</Badge>}
      </button>
      <button onClick={onHome} aria-label="Home" style={{ background: "transparent", border: "none", padding: 0, cursor: "pointer" }}>
        <Logo />
      </button>
      <span style={{ marginLeft: "auto" }}>{note}</span>
      <button style={key} aria-label="You: characters, voice and settings" aria-current={onYou ? "page" : undefined} onClick={onYouPage}>
        <SealMark seal={youSeal} size={32} rotate={-8} />
      </button>
    </header>
  );
}

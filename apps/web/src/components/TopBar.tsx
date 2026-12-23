import { Button, Logo, pageWidth, SealMark } from "@bardcast/app-kit";
import { type Seal } from "@bardcast/brand";
import type { ReactNode } from "react";
import { path } from "../routes.js";
import { Badge } from "./SideMenu.js";
import { MenuIcon } from "./SidePanel.js";

/** Signed in, this is all there is to steer by: the menu on the left, home, and you on the right. */
export function TopBar({ wide = false, pending, youSeal, onYou, onMenu, note }: { /** As wide as the DM console under it. */ wide?: boolean; /** Things waiting at home. */ pending: number; youSeal: Seal; onYou: boolean; onMenu: () => void; note?: ReactNode }) {
  return (
    <header style={{ position: "relative", zIndex: 1, display: "flex", alignItems: "center", gap: 6, padding: "8px 14px", width: "100%", maxWidth: wide ? pageWidth.console : pageWidth.phone, margin: "0 auto", boxSizing: "border-box" }}>
      <Button look="icon" style={{ position: "relative" }} aria-label={pending > 0 ? `Menu, ${pending} waiting` : "Menu"} aria-haspopup="dialog" onClick={onMenu}>
        <MenuIcon />
        {pending > 0 && <Badge style={{ position: "absolute", top: 2, right: 0 }}>{pending}</Badge>}
      </Button>
      <Button look="bare" href={path.home} aria-label="Home">
        <Logo />
      </Button>
      <span style={{ marginLeft: "auto" }}>{note}</span>
      <Button look="icon" href={path.you} aria-label="You: voice, seal and settings" aria-current={onYou ? "page" : undefined}>
        <SealMark seal={youSeal} size={32} rotate={-8} />
      </Button>
    </header>
  );
}

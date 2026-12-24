import { Button, Logo, pageWidth, SealMark } from "@bardcast/app-kit";
import { type Seal } from "@bardcast/brand";
import type { ReactNode } from "react";
import { path } from "../routes.js";
import { Badge } from "./SideMenu.js";
import { MenuIcon } from "./SidePanel.js";

/** Signed in, this is all there is to steer by: the menu on the left, home, and you on the right. */
export function TopBar({ wide = false, pending, youSeal, onYou, onMenu, note }: { /** As wide as the DM console under it. */ wide?: boolean; /** Things waiting at home. */ pending: number; youSeal: Seal; onYou: () => void; onMenu: () => void; note?: ReactNode }) {
  return (
    <header className="relative z-1 mx-auto flex w-full items-center gap-1.5 px-3.5 py-2" style={{ maxWidth: wide ? pageWidth.console : pageWidth.phone }}>
      <Button look="icon" className="relative" aria-label={pending > 0 ? `Menu, ${pending} waiting` : "Menu"} aria-haspopup="dialog" onClick={onMenu}>
        <MenuIcon />
        {pending > 0 && <Badge className="absolute top-0.5 right-0">{pending}</Badge>}
      </Button>
      <Button look="bare" href={path.home} aria-label="Home">
        <Logo />
      </Button>
      <span className="ml-auto">{note}</span>
      <Button look="icon" aria-label="You: characters, voice and settings" aria-haspopup="dialog" onClick={onYou}>
        <SealMark seal={youSeal} size={32} rotate={-8} />
      </Button>
    </header>
  );
}

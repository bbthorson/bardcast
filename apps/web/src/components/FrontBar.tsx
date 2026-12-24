import { Button, Logo } from "@bardcast/app-kit";
import { voice } from "@bardcast/brand";
import { useState, type ReactNode } from "react";
import { path } from "../routes.js";
import { MenuIcon, SidePanel } from "./SidePanel.js";

/** The bar before anyone's signed in, and the menu behind it: everything that isn't playing. */
export function FrontBar({ onOpenLogin, onHost, onHome, children }: { onOpenLogin: () => void; /** Sign in, then start a campaign. */ onHost: () => void; onHome?: () => void; /** At its right-hand end. */ children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  // One dialog at a time.
  const then = (go: () => void) => () => {
    setOpen(false);
    go();
  };
  return (
    <header className="flex flex-none items-center gap-1.5 px-3.5 py-2">
      <Button look="icon" aria-label="Menu" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <MenuIcon />
      </Button>
      <Button look="bare" href={path.home} aria-label="Home" onClick={onHome}>
        <Logo />
      </Button>
      {children && <div className="ml-auto">{children}</div>}
      {open && (
        <SidePanel side="left" label="Menu" heading={<Logo />} onClose={() => setOpen(false)}>
          <div className="flex flex-col items-start gap-3 px-3 py-2">
            <h2 className="type-h3">Running the game?</h2>
            <p className="type-muted">You're the DM: send the questions, check the script and the rolls, and publish episodes, all from one console. Your players answer when they can. Hosting is by invitation while we get started.</p>
            <Button onClick={then(onHost)}>{voice.host}</Button>
            <h2 className="type-h3 mt-5">Got an invitation?</h2>
            <Button href={path.join}>Join with a code</Button>
            <h2 className="type-h3 mt-5">Been here before?</h2>
            <Button onClick={then(onOpenLogin)}>Sign in</Button>
          </div>
          <div className="mt-auto px-3 pt-7 pb-0">
            <p className="type-small mb-1">Your character is yours, and comes with you to every campaign. We only clone your voice if you say yes.</p>
            <Button look="link" href={path.data} className="inline-block px-0 py-3 text-button-small">
              What's yours and what's shared
            </Button>
          </div>
        </SidePanel>
      )}
    </header>
  );
}

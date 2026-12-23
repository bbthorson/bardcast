import { Button, Logo } from "@bardcast/app-kit";
import { voice } from "@bardcast/brand";
import { useState, type ReactNode } from "react";
import { path } from "../routes.js";
import { styles } from "../ui.js";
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
    <header style={{ flex: "none", display: "flex", alignItems: "center", gap: 6, padding: "8px 14px" }}>
      <Button look="icon" aria-label="Menu" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <MenuIcon />
      </Button>
      <Button look="bare" href={path.home} aria-label="Home" onClick={onHome}>
        <Logo />
      </Button>
      {children && <div style={{ marginLeft: "auto" }}>{children}</div>}
      {open && (
        <SidePanel side="left" label="Menu" heading={<Logo />} onClose={() => setOpen(false)}>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: "8px 12px" }}>
            <h2 style={styles.h3}>Running the game?</h2>
            <p style={styles.muted}>You're the DM: send the questions, check the script and the rolls, and publish episodes, all from one console. Your players answer when they can. Hosting is by invitation while we get started.</p>
            <Button onClick={then(onHost)}>{voice.host}</Button>
            <h2 style={{ ...styles.h3, marginTop: 20 }}>Got an invitation?</h2>
            <Button href={path.join}>Join with a code</Button>
            <h2 style={{ ...styles.h3, marginTop: 20 }}>Been here before?</h2>
            <Button onClick={then(onOpenLogin)}>Sign in</Button>
          </div>
          <div style={{ padding: "28px 12px 0", marginTop: "auto" }}>
            <p style={{ ...styles.small, marginBottom: 4 }}>Your character is yours, and comes with you to every campaign. We only clone your voice if you say yes.</p>
            <Button look="link" href={path.data} style={{ fontSize: 15, padding: "12px 0", display: "inline-block" }}>
              What's yours and what's shared
            </Button>
          </div>
        </SidePanel>
      )}
    </header>
  );
}

import { Button, Dialog, Logo } from "@bardcast/app-kit";
import { color, font, shadow, texture, voice } from "@bardcast/brand";
import type { CSSProperties, ReactNode } from "react";
import { campaign } from "../fixtures/gawain.js";
import { path } from "../routes.js";
import { whereYouAre, type Table } from "../tables.js";
import { LoadFailed, styles } from "../ui.js";

/**
 * The menu that slides in from the left: home, your characters, then your campaigns,
 * then the ways into another. Following any link in it closes it.
 */
export function SideMenu({
  onClose,
  tables,
  loading,
  failed,
  onRetry,
  pending,
  waiting,
  here,
}: {
  onClose: () => void;
  tables: Table[];
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  /** How many things are waiting at home. */
  pending: number;
  /** The campaigns with something waiting in them. */
  waiting: ReadonlySet<string>;
  /** Where they are now: "home", "characters", or a campaign's id. */
  here: string | undefined;
}) {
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

        <Row on={here === "home"} title="The Lantern" note={pending > 0 ? "Home · your turn" : "Home · nothing waiting"} badge={pending} href={path.home} />
        <Row on={here === "characters"} title="Your characters" note="Who you play, and making someone new" href={path.characters} />

        <h2 style={{ ...styles.eyebrow, padding: "20px 12px 6px" }}>Your campaigns</h2>
        {loading ? (
          <p style={{ ...styles.muted, padding: "0 12px" }}>Loading your campaigns…</p>
        ) : failed ? (
          <LoadFailed what="your campaigns" onRetry={onRetry} />
        ) : tables.length > 0 ? (
          tables.map((t) => (
            <Row
              key={t.id}
              on={here === t.id}
              title={t.campaign.title}
              note={`${t.isDm ? "You're the DM · " : ""}${whereYouAre(t)}`}
              badge={waiting.has(t.id)}
              href={path.campaign(t.id)}
            />
          ))
        ) : (
          <Row on={here === campaign.id} title={campaign.title} note="A sample campaign, to look around" href={path.campaign(campaign.id)} />
        )}

        <div style={{ ...styles.row, padding: "20px 0 0 4px", marginTop: "auto" }}>
          <Button href={path.create}>{voice.host}</Button>
          <Button look="quiet" href={path.join}>
            Join with a code
          </Button>
        </div>
      </nav>
    </Dialog>
  );
}

function Row({ on, title, note, badge, href }: { on: boolean; title: string; note: string; /** A count, or just that something's waiting. */ badge?: number | boolean; href: string }) {
  return (
    <Button
      look="bare"
      href={href}
      aria-current={on ? "page" : undefined}
      style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 56, boxSizing: "border-box", padding: "10px 12px", borderRadius: 8, background: on ? color.feltRaised : "transparent", color: color.chalk }}
    >
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", fontFamily: font.display, fontSize: 19, lineHeight: 1.2, overflowWrap: "anywhere" }}>{title}</span>
        <span style={{ display: "block", fontSize: 13, lineHeight: 1.4, color: color.chalkDim }}>{note}</span>
      </span>
      {badge ? <Badge>{badge === true ? null : badge}</Badge> : null}
    </Button>
  );
}

/** Something's waiting: how many, or just a dot. */
export function Badge({ children, style }: { children?: ReactNode; style?: CSSProperties }) {
  const dot = children === null || children === undefined;
  return (
    <span
      role={dot ? "img" : undefined}
      aria-label={dot ? "Something's waiting" : `${String(children)} waiting`}
      style={{ flex: "none", boxSizing: "border-box", minWidth: dot ? 10 : 18, height: dot ? 10 : 18, padding: dot ? 0 : "0 5px", borderRadius: 9, background: color.hearthInk, color: color.chalk, fontFamily: font.mono, fontSize: 11, lineHeight: "18px", textAlign: "center", ...style }}
    >
      {children}
    </span>
  );
}

import { Button, Logo } from "@bardcast/app-kit";
import { color, font, voice } from "@bardcast/brand";
import type { CSSProperties, ReactNode } from "react";
import { campaign } from "../fixtures/gawain.js";
import { useMayHost } from "../hosting.js";
import { path } from "../routes.js";
import { whereYouAre, type Table } from "../tables.js";
import { LoadFailed, styles } from "../ui.js";
import { Entry, SidePanel } from "./SidePanel.js";

/**
 * The menu that slides in from the left: home, then your campaigns,
 * then the ways into another.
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
  /** Where they are now: "home", or a campaign's id. */
  here: string | undefined;
}) {
  const mayHost = useMayHost();
  return (
    <SidePanel side="left" label="Menu" heading={<Logo />} onClose={onClose}>
      <Entry on={here === "home"} title="The Lantern" note={pending > 0 ? "Home · your turn" : "Home · nothing waiting"} badge={pending > 0 && <Badge>{pending}</Badge>} href={path.home} />

      <h2 style={{ ...styles.eyebrow, padding: "20px 12px 6px" }}>Your campaigns</h2>
      {loading ? (
        <p style={{ ...styles.muted, padding: "0 12px" }}>Loading your campaigns…</p>
      ) : failed ? (
        <LoadFailed what="your campaigns" onRetry={onRetry} />
      ) : tables.length > 0 ? (
        tables.map((t) => (
          <Entry
            key={t.id}
            on={here === t.id}
            title={t.campaign.title}
            note={`${t.isDm ? "You're the DM · " : ""}${whereYouAre(t)}`}
            hand={waiting.has(t.id) ? "Your turn." : undefined}
            href={path.campaign(t.id)}
          />
        ))
      ) : (
        <Entry on={here === campaign.id} title={campaign.title} note="A sample campaign, to look around" href={path.campaign(campaign.id)} />
      )}

      <div style={{ ...styles.row, padding: "20px 0 0 4px", marginTop: "auto" }}>
        {mayHost && <Button href={path.create}>{voice.host}</Button>}
        <Button look="quiet" href={path.join}>
          Join with a code
        </Button>
      </div>
    </SidePanel>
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

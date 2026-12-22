import { Logo } from "@bardcast/app-kit";
import { color, font, shadow, texture, wash } from "@bardcast/brand";
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { campaign } from "../fixtures/gawain.js";
import { whereYouAre, type Table } from "../tables.js";
import { LoadFailed, styles } from "../ui.js";

/**
 * The menu that slides in from the left: what needs you, then your campaigns,
 * then the ways into another. A native dialog, so focus stays inside, Escape
 * closes it, and focus goes back to the button that opened it.
 */
export function SideMenu({
  open,
  onClose,
  tables,
  loading,
  failed,
  onRetry,
  pending,
  waiting,
  here,
  onHome,
  onOpenCampaign,
  onCreate,
  onJoin,
}: {
  open: boolean;
  onClose: () => void;
  tables: Table[];
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  /** How many things are waiting in Up next. */
  pending: number;
  /** The campaigns with something waiting in them. */
  waiting: ReadonlySet<string>;
  /** Where they are now: "home", or a campaign's id. */
  here: string | undefined;
  onHome: () => void;
  onOpenCampaign: (id: string) => void;
  onCreate: () => void;
  onJoin: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);
  const go = (then: () => void) => () => {
    onClose();
    then();
  };

  return (
    <dialog
      ref={dialog}
      className="bc-menu"
      aria-label="Menu"
      onClose={onClose}
      // The dialog fills its own box, so a click on the element itself is a click beside it.
      onClick={(e) => {
        if (e.target === dialog.current) onClose();
      }}
      style={{ "--bc-scrim": wash.room, position: "fixed", inset: "0 auto 0 0", margin: 0, padding: 0, border: "none", width: "min(320px, 86vw)", height: "100dvh", maxHeight: "none", ...texture.felt, color: color.chalk, fontFamily: font.ui, boxShadow: shadow.sheet } as CSSProperties}
    >
      <nav aria-label="Main" style={{ display: "flex", flexDirection: "column", gap: 4, minHeight: "100%", boxSizing: "border-box", padding: "12px 12px calc(20px + env(safe-area-inset-bottom))" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 0 12px 8px" }}>
          <Logo />
          <button style={styles.back} onClick={onClose}>
            Close
          </button>
        </div>

        <Row on={here === "home"} title="Up next" note={pending > 0 ? "Your turn" : "Nothing waiting"} badge={pending} onClick={go(onHome)} />

        <h2 style={{ ...styles.eyebrow, fontWeight: 400, padding: "20px 12px 6px" }}>Your campaigns</h2>
        {loading ? (
          <p style={{ ...styles.muted, margin: 0, padding: "0 12px" }}>Loading your campaigns…</p>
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
              onClick={go(() => onOpenCampaign(t.id))}
            />
          ))
        ) : (
          <Row on={here === campaign.id} title={campaign.title} note="A sample campaign, to look around" onClick={go(() => onOpenCampaign(campaign.id))} />
        )}

        <div style={{ ...styles.row, padding: "20px 0 0 4px", marginTop: "auto" }}>
          <button style={styles.compact} onClick={go(onCreate)}>
            Start a campaign
          </button>
          <button style={styles.quiet} onClick={go(onJoin)}>
            Join with a code
          </button>
        </div>
      </nav>
    </dialog>
  );
}

function Row({ on, title, note, badge, onClick }: { on: boolean; title: string; note: string; /** A count, or just that something's waiting. */ badge?: number | boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      aria-current={on ? "page" : undefined}
      style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", minHeight: 56, padding: "10px 12px", border: "none", borderRadius: 8, background: on ? color.feltRaised : "transparent", color: color.chalk, font: "inherit", textAlign: "left", cursor: "pointer" }}
    >
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", fontFamily: font.display, fontSize: 19, lineHeight: 1.2, overflowWrap: "anywhere" }}>{title}</span>
        <span style={{ display: "block", fontSize: 13, lineHeight: 1.4, color: color.chalkDim }}>{note}</span>
      </span>
      {badge ? <Badge>{badge === true ? null : badge}</Badge> : null}
    </button>
  );
}

/** Something's waiting: how many, or just a dot. */
export function Badge({ children, style }: { children?: ReactNode; style?: CSSProperties }) {
  const dot = children === null || children === undefined;
  return (
    <span
      role={dot ? "img" : undefined}
      aria-label={dot ? "Something's waiting" : `${String(children)} waiting`}
      style={{ flex: "none", boxSizing: "border-box", minWidth: dot ? 10 : 18, height: dot ? 10 : 18, padding: dot ? 0 : "0 5px", borderRadius: 9, background: color.hearth, color: color.chalk, fontFamily: font.mono, fontSize: 11, lineHeight: "18px", textAlign: "center", ...style }}
    >
      {children}
    </span>
  );
}

import { Backdrop } from "../components/Backdrop.js";
import { styles, LogoBar } from "../ui.js";

/** The fire is lit, and nobody is there yet. */
const NOBODY: [] = [];

/**
 * A question, episode or campaign link opened signed out, usually from the
 * party's group chat. Only members can read the campaign, so this can't name
 * it; signing in comes back to the same link (see `returnTo` in session.ts).
 */
export function SharedGate({ kind, onOpenLogin }: { kind: "question" | "episode" | "campaign"; onOpenLogin: () => void }) {
  const { title, body, cta } = {
    question: { title: "Your DM has a question for you", body: "Sign in and we'll bring you straight back here to answer it out loud.", cta: "Sign in to answer" },
    episode: { title: "A new episode is out", body: "Sign in and we'll bring you straight back here to listen.", cta: "Sign in to listen" },
    campaign: { title: "Welcome back", body: "Sign in and we'll bring you straight back to your campaign.", cta: "Sign in" },
  }[kind];
  return (
    <>
      <Backdrop camp={NOBODY} />
      <LogoBar />
      <div style={styles.page}>
        <h1 style={styles.h1}>{title}</h1>
        <p style={styles.lede}>{body}</p>
        <button style={{ ...styles.candle, marginTop: 24 }} onClick={onOpenLogin}>
          {cta}
        </button>
        <p style={{ ...styles.muted, marginTop: 16 }}>Only this campaign's players and DM can open it. Not in it yet? Ask your DM for an invite link.</p>
      </div>
    </>
  );
}

import { Backdrop } from "../components/Backdrop.js";
import { styles, LogoBar } from "../ui.js";

/** The fire is lit, and nobody is there yet. */
const NOBODY: [] = [];

/**
 * An invite link opened signed out. The invite itself is only readable once
 * signed in, so this can't name the campaign; signing in comes back to the same
 * link (see `returnTo` in session.ts) and the player picks who to bring.
 */
export function InvitedGate({ onOpenLogin }: { onOpenLogin: () => void }) {
  return (
    <>
      <Backdrop camp={NOBODY} />
      <LogoBar />
      <div style={styles.page}>
        <h1 style={styles.h1}>You're invited to a campaign</h1>
        <p style={styles.lede}>
          Your DM wants you in the party. Sign in and we'll bring you straight back here to choose your character.
        </p>
        <button style={{ ...styles.candle, marginTop: 24 }} onClick={onOpenLogin}>
          Sign in to join
        </button>
        <p style={{ ...styles.muted, marginTop: 16 }}>
          You'll use your Bluesky account. Don't have one? You can make one from the sign-in box.
        </p>
      </div>
    </>
  );
}

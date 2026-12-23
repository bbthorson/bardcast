import { Button, Page } from "@bardcast/app-kit";
import { Backdrop } from "../components/Backdrop.js";
import { styles, LogoBar } from "../ui.js";

/** What somebody was on their way to. Another kind of link is another entry. */
const GATES = {
  invite: {
    title: "You're invited to a campaign",
    body: "Your DM wants you in the party. Sign in and we'll bring you straight back here to choose your character.",
    cta: "Sign in to join",
    note: "You'll use your Bluesky account. Don't have one? You can make one from the sign-in box.",
  },
  question: {
    title: "Your DM has a question for you",
    body: "Sign in and we'll bring you straight back here to answer it out loud.",
    cta: "Sign in to answer",
    note: "Only this campaign's players and DM can open it. Not in it yet? Ask your DM for an invite link.",
  },
  episode: {
    title: "A new episode is out",
    body: "Sign in and we'll bring you straight back here to listen.",
    cta: "Sign in to listen",
    note: "Only this campaign's players and DM can open it. Not in it yet? Ask your DM for an invite link.",
  },
  campaign: {
    title: "Welcome back",
    body: "Sign in and we'll bring you straight back to your campaign.",
    cta: "Sign in",
    note: "Only this campaign's players and DM can open it. Not in it yet? Ask your DM for an invite link.",
  },
} as const;

/**
 * A link opened signed out, usually from the party's group chat. Only members
 * can read a campaign (or an invite), so this can't name it; signing in comes
 * back to the same link (see `returnTo` in session.ts).
 */
export function Gate({ to, newHere, onOpenLogin }: { to: keyof typeof GATES; /** Where someone new can start instead. */ newHere?: string | undefined; onOpenLogin: () => void }) {
  const { title, body, cta, note } = GATES[to];
  return (
    <>
      <Backdrop fire />
      <LogoBar />
      <Page title={title} lede={body}>
        <div style={styles.row}>
          <Button look="candle" onClick={onOpenLogin}>
            {cta}
          </Button>
          {newHere && (
            <Button look="paper" href={newHere}>
              I'm new here
            </Button>
          )}
        </div>
        <p style={{ ...styles.muted, marginTop: 16 }}>{note}</p>
      </Page>
    </>
  );
}

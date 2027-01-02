import { Button, Page } from "@bardcast/app-kit";
import { Backdrop } from "../components/Backdrop.js";
import { LogoBar } from "../ui.js";

/** What somebody was on their way to. Another kind of link is another entry. */
const GATES = {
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
 * can read a campaign, so this can't name it; signing in comes back to the same
 * link (see `returnTo` in session.ts). An invite has its own (Friends.tsx).
 */
export function Gate({ to, onOpenLogin }: { to: keyof typeof GATES; onOpenLogin: () => void }) {
  const { title, body, cta, note } = GATES[to];
  return (
    <>
      <Backdrop fire />
      <LogoBar />
      <Page title={title} lede={body}>
        <Button look="next" className="self-start" onClick={onOpenLogin}>
          {cta}
        </Button>
        <p className="type-muted mt-4">{note}</p>
      </Page>
    </>
  );
}

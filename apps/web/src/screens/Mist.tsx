import { Button, Page, QuestionSheet, Sheet } from "@bardcast/app-kit";
import { font, on } from "@bardcast/brand";
import { MAX_AUDIO_DURATION_MS, OPENER_QUESTION, type Creation } from "@bardcast/domain";
import { useEffect, useState, type ReactNode } from "react";
import { Fog } from "../components/Fog.js";
import { firstAnswer } from "../firstAnswer.js";
import { path } from "../routes.js";
import { LogoBar, styles } from "../ui.js";
import { CreationWalk } from "./CreationWalk.js";

/** How long somebody looks at the question before the voice helps. */
const STUCK_MS = 10_000;
/** Nobody yet, still by the fire. */
const NOBODY: Pick<Creation, "status" | "turns" | "settled" | "name"> = { status: "talking", turns: [], settled: {}, name: {} };

/** Something said in the mist. */
export function Said({ children }: { children: ReactNode }) {
  return <p style={{ fontFamily: font.display, fontSize: 21, lineHeight: 1.35, color: on.text, margin: 0, textWrap: "pretty" }}>“{children}”</p>;
}

/** What the voice says before the first question, and the hint if they're stuck. `children` is the question itself. */
export function InTheMist({ invited = false, children }: { invited?: boolean; children: ReactNode }) {
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setStuck(true), STUCK_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <h1 style={{ ...styles.h1, fontSize: 30 }}>Someone is out here with you.</h1>
      <Said>{invited ? "They're waiting for you. Hold on, I can hear you, but I can't see you." : "Hold on. I can hear you, but I can't see you."}</Said>
      {children}
      <div role="status">{stuck && <Said>Doesn't have to be true yet. Say the first thing.</Said>}</div>
    </div>
  );
}

/**
 * The mist, for someone who hasn't signed in: they start playing by answering
 * the first question, and sign in to keep the answer. SessionZero picks it up
 * from there, on the same stretch of road.
 */
export function Mist({ invited, onSignIn, onLeave }: { invited: boolean; /** `keeping` an answer, or only coming back. */ onSignIn: (keeping: boolean) => void; onLeave: () => void }) {
  // Unknown until we've looked: they may have come back from the sign-in page without signing in.
  const [answered, setAnswered] = useState<boolean | null>(null);
  useEffect(() => {
    void firstAnswer.held().then((held) => setAnswered(held !== null));
  }, []);

  const throwAway = async () => {
    await firstAnswer.drop();
    setAnswered(false);
  };

  return (
    <>
      <CreationWalk id="nobody" creation={NOBODY} hue={0} entering={false} />
      <Fog thickness={answered ? "thin" : "thick"} closing />
      <LogoBar />
      {answered !== null && (
        <Page style={{ paddingBottom: 150 }}>
          <div className="bc-in-the-mist" key={String(answered)}>
            {answered ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                <h1 style={{ ...styles.h1, fontSize: 30 }}>Ha. All right.</h1>
                <Said>Come closer, so I know who to give this to.</Said>
                <Sheet>
                  <p style={styles.muted}>Sign in to keep your answer, and the character it turns into.</p>
                  <div style={styles.row}>
                    <Button look="candle" onClick={() => onSignIn(true)}>
                      Continue
                    </Button>
                    <Button look="quiet" onClick={() => void throwAway()}>
                      Answer again
                    </Button>
                  </div>
                  <p style={styles.small}>Your answer is only on this device. Answering again, or going back to the fire, throws it away.</p>
                </Sheet>
              </div>
            ) : (
              <InTheMist invited={invited}>
                <QuestionSheet
                  asked={{ text: OPENER_QUESTION }}
                  answer={{
                    sendLabel: "That's my answer",
                    typing: {},
                    onSend: async (answer) => {
                      await firstAnswer.hold(answer);
                      setAnswered(true);
                      window.scrollTo({ top: 0 });
                    },
                  }}
                />
                <p style={{ ...styles.small, color: on.text }}>Up to {MAX_AUDIO_DURATION_MS / 1000} seconds. It stays on this device until you sign in.</p>
              </InTheMist>
            )}
            <div style={{ ...styles.row, alignItems: "center", marginTop: 20 }}>
              {!answered && (
                <Button look="paper" onClick={() => onSignIn(false)}>
                  Been here before? Sign in
                </Button>
              )}
              <Button look="link" href={path.home} onClick={onLeave} style={{ color: on.text }}>
                Back to the fire
              </Button>
            </div>
          </div>
        </Page>
      )}
    </>
  );
}

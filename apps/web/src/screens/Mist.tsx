import { Button, QuestionSheet, type Answer } from "@bardcast/app-kit";
import { color } from "@bardcast/brand";
import { OPENERS, type OpenerId } from "@bardcast/domain";
import { useEffect, useState, type ReactNode } from "react";
import { FrontBar } from "../components/FrontBar.js";
import { Aside, Speech, Stage, useDock } from "../components/Stage.js";
import { answeredVia, firstAnswer } from "../firstAnswer.js";
import { styles } from "../ui.js";
import { CAST } from "./landing/demo.js";
import { Road } from "./landing/Road.js";

/** How long somebody looks at the question before the voice helps. */
const STUCK_MS = 10_000;

/** Who's asking, by what they ask. */
const ASKERS = {
  nobody: { ...CAST.voice, title: "Someone is out here with you.", says: "I can hear you, but I can't see you." },
  road: { ...CAST.mara, title: "Mara is out here with you.", says: "I can hear you, stray, but I can't see you." },
} satisfies Record<OpenerId, { name: string; hue: number; title: string; says: string }>;

/** What they say to an answer, by how it was given. */
const REPLIES = {
  voice: "Ha. All right. Come closer, so I know who to give this to.",
  text: "Got it. Come closer, so I know who to give this to.",
} as const;

/** Something said to you in the mist. */
export function Said({ opener, children }: { opener: OpenerId; children: ReactNode }) {
  const { name, hue } = ASKERS[opener];
  return (
    <Speech who={name} hue={hue}>
      “{children}”
    </Speech>
  );
}

/** What the voice says before the first question, the question itself (`children`, if it isn't in the dock), and a hint if they're stuck. */
export function InTheMist({ opener, invited = false, children }: { opener: OpenerId; invited?: boolean; children?: ReactNode }) {
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setStuck(true), STUCK_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <h1 className="bc-from-above" style={{ ...styles.h1, fontSize: 28, textAlign: "center" }}>
        {ASKERS[opener].title}
      </h1>
      <Said opener={opener}>
        {invited && "They're waiting for you. "}Hold on. {ASKERS[opener].says}
      </Said>
      {children}
      <div role="status" style={{ display: "flex", flexDirection: "column" }}>
        {stuck && <Said opener={opener}>Doesn't have to be true yet. Say the first thing.</Said>}
      </div>
    </div>
  );
}

/**
 * The mist, for someone who hasn't signed in: they start playing by answering
 * the first question, and sign in to keep the answer. SessionZero picks it up
 * from there, on the same stretch of road.
 */
export function Mist({ invited, asked, onSignIn, onHost, onLeave }: { invited: boolean; /** What they were just asked, if they played the chapter. */ asked: OpenerId | undefined; /** `keeping` an answer, or only coming back. */ onSignIn: (keeping: boolean) => void; onHost: () => void; onLeave: () => void }) {
  const [dockRef, dock] = useDock();
  // Unknown until we've looked: they may have come back from the sign-in page without signing in.
  const [held, setHeld] = useState<{ opener: OpenerId; answer: Answer } | null>();
  useEffect(() => {
    void firstAnswer.held().then(setHeld);
  }, []);
  const opener = held?.opener ?? asked ?? "nobody";

  const throwAway = async () => {
    await firstAnswer.drop();
    setHeld(null);
  };

  return (
    <>
      <Road moment={held ? "mist_held" : "mist_voice"} sight={held && opener === "road" ? ["mara"] : []} speaking={null} lantern={Boolean(held)} closing={!asked} lift={dock} />
      <Stage
        bar={<FrontBar onOpenLogin={() => onSignIn(Boolean(held))} onHost={onHost} onHome={onLeave} />}
        dockRef={dockRef}
        dock={
          held === undefined ? null : held ? (
            <>
              <Aside>Sign in to keep your answer, and the character it turns into. It's only on this device: answering again, or going home, throws it away.</Aside>
              <Button look="paper" onClick={() => void throwAway()}>
                Answer again
              </Button>
              <Button look="candle" onClick={() => onSignIn(true)}>
                Continue
              </Button>
            </>
          ) : (
            <>
              <QuestionSheet
                apart
                asked={{ text: OPENERS[opener] }}
                answer={{
                  sendLabel: "That's my answer",
                  typing: {},
                  onSend: async (answer) => {
                    await firstAnswer.hold(answer, opener);
                    setHeld({ opener, answer });
                  },
                }}
              />
              <Aside>
                It stays on this device until you{" "}
                <Button look="link" style={{ color: color.chalk, display: "inline" }} onClick={() => onSignIn(false)}>
                  sign in
                </Button>
                .
              </Aside>
            </>
          )
        }
      >
        {held === undefined ? null : held ? (
          <div role="log" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <Speech who="you">{held.answer.text ? `“${held.answer.text}”` : "You answered out loud."}</Speech>
            <Said opener={opener}>{REPLIES[answeredVia(held.answer)]}</Said>
          </div>
        ) : (
          <InTheMist opener={opener} invited={invited} />
        )}
      </Stage>
    </>
  );
}

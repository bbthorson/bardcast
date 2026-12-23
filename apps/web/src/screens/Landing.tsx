import { Button, Logo, Page, Section, Sheet, useReducedMotion } from "@bardcast/app-kit";
import { color, font, on, shape, voice, voiceColor, wash } from "@bardcast/brand";
import type { OpenerId } from "@bardcast/domain";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { path } from "../routes.js";
import { Die, styles } from "../ui.js";
import { BONUS, CAST, CHAPTERS, CHOICES, COLD_OPEN, DC, MIST_FROM, resultOf, throwDie, type Choice, type Ending, type Scene } from "./landing/demo.js";
import { Road } from "./landing/Road.js";
import { useScene } from "./landing/useScene.js";

/**
 * The public home page: a chapter you can play (docs/brand.md, "Home"). It
 * opens on the road, stops for your turn, rolls for it, and ends on a question
 * the mist goes on to ask (screens/Mist.tsx). Nothing here needs a server.
 */
type Stage = { at: "camp" } | { at: "open" } | { at: "turn" } | { at: "after"; choice: Choice; die: number };

export function Landing({ onAnswer, onOpenLogin, onHost }: { /** Into the mist, to answer what the chapter ended on. */ onAnswer: (opener: OpenerId) => void; onOpenLogin: () => void; /** Sign in, then start a campaign. */ onHost: () => void }) {
  const still = useReducedMotion();
  const scene = useScene(still);
  const [stage, setStage] = useState<Stage>({ at: "camp" });
  // The opening plays itself out into your turn.
  const at = stage.at === "open" && scene.over ? "turn" : stage.at;
  const ending = stage.at === "after" ? endingOf(stage.choice, stage.die) : null;
  const speaking = scene.now < 0 ? null : (at === "open" ? COLD_OPEN : ending)?.lines[scene.now]?.who ?? null;

  // Each part starts at its own heading, at the top of the page.
  const heading = useRef<HTMLHeadingElement>(null);
  const turns = useRef(at);
  useEffect(() => {
    if (turns.current === at) return;
    turns.current = at;
    scrollTo({ top: 0 });
    heading.current?.focus({ preventScroll: true });
  }, [at]);

  const start = () => {
    setStage({ at: "open" });
    scene.play(COLD_OPEN);
  };
  const choose = (choice: Choice) => {
    const die = throwDie();
    setStage({ at: "after", choice, die });
    scene.play(endingOf(choice, die));
  };

  return (
    <>
      <Road leg={at === "camp" ? "camp" : at === "after" ? "after" : at === "turn" || scene.now >= MIST_FROM ? "mist" : "road"} sight={ending?.sight ?? []} speaking={speaking} />
      <Page style={{ paddingBottom: 200 }}>
        {/* By the fire, what's further down waits below whoever's sitting there. */}
        <div style={{ minHeight: at === "camp" ? "calc(100dvh - 60px)" : undefined }}>
          <div style={{ ...styles.row, justifyContent: "space-between", alignItems: "center", flexWrap: "nowrap", marginBottom: 12 }}>
            <Logo />
            <Button look="quiet" style={{ color: color.chalk, padding: "0 4px" }} onClick={onOpenLogin}>
              Sign in
            </Button>
          </div>

          {at === "camp" && (
            <header style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 20 }}>
              <h1 ref={heading} tabIndex={-1} style={{ ...styles.h1, fontSize: "clamp(32px,8.6vw,44px)", lineHeight: 1.08, outline: "none", textWrap: "balance" }}>
                {/* "three-hour" stays on one line. */}
                {voice.headline.split(" ").map((word, i) => (
                  <span key={i}>
                    <span style={{ whiteSpace: "nowrap" }}>{word}</span>{" "}
                  </span>
                ))}
              </h1>
              <p style={{ ...styles.lede, color: on.text, textWrap: "pretty" }}>Take a two-minute turn on your own time. Bardcast rolls the dice, writes the chapter, and voices the episode for the road.</p>
            </header>
          )}

          <Sheet style={{ gap: 14 }}>
            {at === "camp" ? (
              <>
                <Chapters />
                <Button look="candle" onClick={start}>
                  {COLD_OPEN.audio ? `Play chapter 2 (${COLD_OPEN.seconds}s)` : voice.cta}
                </Button>
                <p style={styles.small}>Your turn in {COLD_OPEN.seconds} seconds. No account needed.</p>
              </>
            ) : (
              <p style={styles.meta}>Chapter 2 · {CHAPTERS[1].title}</p>
            )}

            {at === "open" && (
              <>
                <Heading of={heading}>On the tavern road</Heading>
                <Button look="candleSmall" style={{ alignSelf: "flex-start" }} onClick={scene.skip}>
                  Skip to my turn
                </Button>
                <Lines scene={COLD_OPEN} now={scene.now} />
              </>
            )}

            {at === "turn" && (
              <>
                <Lines scene={{ ...COLD_OPEN, lines: COLD_OPEN.lines.slice(-1) }} now={-1} />
                <Heading of={heading}>What do you do?</Heading>
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {CHOICES.map((c) => (
                    <Button key={c.id} look="bare" className="bc-choice" onClick={() => choose(c)} style={{ display: "flex", flexDirection: "column", gap: 2, minHeight: 56, padding: "10px 14px", boxSizing: "border-box", justifyContent: "center", border: `2px solid ${color.ink}`, borderRadius: shape.radius.well, background: color.vellumRaised }}>
                      <span style={{ fontSize: 17, fontWeight: 600 }}>{c.label}</span>
                      <span style={styles.meta}>
                        {c.skill} · you need {DC}
                      </span>
                    </Button>
                  ))}
                </div>
                <details>
                  <summary style={{ ...styles.muted, cursor: "pointer", padding: "12px 0" }}>Read the story so far</summary>
                  <Lines scene={COLD_OPEN} now={-1} />
                </details>
              </>
            )}

            {stage.at === "after" && ending && (
              <>
                <Result choice={stage.choice} die={stage.die} heading={heading} />
                <Lines scene={ending} now={scene.now} />
                <p style={styles.muted}>{ending.plainly}</p>
                <Button look="candle" onClick={() => onAnswer(ending.opener)}>
                  {ending.opener === "road" ? "Answer her out loud" : "Answer it out loud"}
                </Button>
                <Button
                  look="quiet"
                  onClick={() => {
                    scene.skip();
                    setStage({ at: "turn" });
                  }}
                >
                  Try another choice
                </Button>
                <p style={styles.small}>Your answer is how your character begins. You'll sign in after it, to keep it.</p>
              </>
            )}
          </Sheet>
        </div>

        {at === "camp" && (
          <>
            <Section title="Running the game?">
              <Sheet>
                <p style={styles.muted}>You're the DM: send the questions, check the script and the rolls, and publish episodes, all from one console. Your players answer when they can.</p>
                <Button onClick={onHost}>{voice.host}</Button>
              </Sheet>
            </Section>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 8, padding: "28px 40px", margin: "16px -16px 0", background: wash.scrim }}>
              <p style={{ ...styles.small, color: on.text }}>Your character is yours, and comes with you to every campaign. We only clone your voice if you say yes.</p>
              <Button look="link" href={path.data} style={{ fontSize: 15, padding: "12px 0" }}>
                See what's yours and what's shared
              </Button>
            </div>
          </>
        )}
      </Page>
    </>
  );
}

const endingOf = (choice: Choice, die: number): Ending => (resultOf(die).made ? choice.success : choice.setback);

function Heading({ of, children }: { of: RefObject<HTMLHeadingElement | null>; children: ReactNode }) {
  return (
    <h1 ref={of} tabIndex={-1} style={{ ...styles.h2, margin: 0, outline: "none" }}>
      {children}
    </h1>
  );
}

/** The chapters so far. The one that's been told says what happened. */
function Chapters() {
  const [open, setOpen] = useState(false);
  const [told, next] = CHAPTERS;
  const hex = (numeral: string, now: boolean) => (
    <span aria-hidden style={{ flex: "none", width: 44, height: 44, clipPath: shape.hex, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: font.mono, fontSize: 13, background: now ? color.ink : color.vellumLine, color: now ? color.vellum : color.inkDim }}>
      {numeral}
    </span>
  );
  return (
    <ol aria-label="Chapters" style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
      <li>
        <Button look="bare" aria-expanded={open} onClick={() => setOpen((o) => !o)} style={{ display: "flex", alignItems: "center", gap: 12, width: "100%" }}>
          {hex(told.numeral, false)}
          <span style={{ flex: 1, ...styles.muted }}>{told.title}</span>
          <span style={{ ...styles.meta, textDecoration: "underline" }}>{open ? "close" : "what happened"}</span>
        </Button>
        {open && <p style={{ ...styles.muted, margin: "6px 0 4px 56px" }}>{told.recap}</p>}
      </li>
      <li aria-current="step" style={{ display: "flex", alignItems: "center", gap: 12 }}>
        {hex(next.numeral, true)}
        <span style={{ fontFamily: font.display, fontSize: 21 }}>{next.title}</span>
      </li>
    </ol>
  );
}

/** Everything that's said, all of it there to read. `now` is the line being heard. */
function Lines({ scene, now }: { scene: Scene; now: number }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {scene.lines.map((l, i) => {
        const who = CAST[l.who];
        const ink = "hue" in who ? voiceColor(who.hue, "vellum") : color.inkDim;
        return (
          <p key={l.at} aria-current={i === now || undefined} style={{ margin: 0, paddingLeft: 12, borderLeft: `3px solid ${i === now ? ink : "transparent"}`, transition: "border-color 200ms ease" }}>
            <span style={{ display: "block", fontSize: 13, fontWeight: 600, color: ink }}>{who.name}</span>
            <span style={{ fontFamily: font.display, fontSize: 17, lineHeight: 1.35, color: color.ink }}>{l.who === "narrator" ? l.line : `“${l.line}”`}</span>
          </p>
        );
      })}
    </div>
  );
}

function Result({ choice, die, heading }: { choice: Choice; die: number; heading: RefObject<HTMLHeadingElement | null> }) {
  const { total, made } = resultOf(die);
  return (
    <div role="status" style={{ display: "flex", alignItems: "center", gap: 14 }}>
      <Die value={die} tone={made ? (die === 20 ? "crit" : "success") : "fail"} label="" rotate={-6} ground="vellum" />
      <div>
        <Heading of={heading}>{made ? "Success" : "Setback"}</Heading>
        <p style={styles.meta}>
          {choice.skill}: {die} + {BONUS} = {total}, and you needed {DC}
        </p>
      </div>
    </div>
  );
}

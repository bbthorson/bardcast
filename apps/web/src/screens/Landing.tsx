import { Button, Dialog, useReducedMotion } from "@bardcast/app-kit";
import { color, font, shadow, shape } from "@bardcast/brand";
import type { OpenerId } from "@bardcast/domain";
import { useEffect, useRef, useState, type Ref } from "react";
import { FrontBar } from "../components/FrontBar.js";
import { Aside, Narration, smoked, Speech, Stage, useDock } from "../components/Stage.js";
import { Die, styles } from "../ui.js";
import { beatOf, BONUS, CAMP, CAST, CHAPTERS, CHOICES, COLD_OPEN, DC, openingMoment, resultOf, SKIP_FROM, throwDie, type Choice, type Ending, type Line, type Moment } from "./landing/demo.js";
import { Road } from "./landing/Road.js";
import { useScene } from "./landing/useScene.js";

/**
 * The public home page: a chapter you can play (docs/brand.md, "Home"). It
 * opens on a campfire up the road, follows the people round it into the mist,
 * stops for your turn, rolls for it, and ends on a question the mist goes on to
 * ask (screens/Mist.tsx). Nothing here needs a server.
 */
type Part = { at: "camp" } | { at: "open" } | { at: "turn" } | { at: "after"; choice: Choice; die: number };

function momentOf(at: Part["at"], now: number): Moment {
  if (at === "camp") return "idle_camp";
  if (at === "open") return openingMoment(now);
  return at === "turn" ? "mist_turn" : "roll_result";
}

export function Landing({ onAnswer, onOpenLogin, onHost }: { /** Into the mist, to answer what the chapter ended on. */ onAnswer: (opener: OpenerId) => void; onOpenLogin: () => void; /** Sign in, then start a campaign. */ onHost: () => void }) {
  const still = useReducedMotion();
  const scene = useScene();
  const [part, setPart] = useState<Part>({ at: "camp" });
  const [reading, setReading] = useState(false);
  const [dockRef, dock] = useDock();
  // The opening plays itself out into your turn.
  const at = part.at === "open" && scene.over ? "turn" : part.at;
  const ending = part.at === "after" ? endingOf(part.choice, part.die) : null;
  const playing = ending ?? COLD_OPEN;
  const lines = at === "camp" ? [] : beatOf(playing, scene.now);
  const speaking = scene.now < 0 ? null : (playing.lines[scene.now]?.who ?? null);

  // The newest line is always in sight.
  const story = useRef<HTMLDivElement>(null);
  const count = lines.length;
  useEffect(() => {
    if (at !== "camp") story.current?.scrollTo({ top: story.current.scrollHeight, behavior: still ? "auto" : "smooth" });
  }, [at, count, scene.over, still]);

  // The button that was pressed has gone, so the keyboard goes to what replaced it.
  const turn = useRef<HTMLButtonElement>(null);
  const was = useRef(at);
  useEffect(() => {
    if (was.current === at) return;
    was.current = at;
    (at === "turn" ? turn.current : story.current)?.focus({ preventScroll: true });
  }, [at]);

  const start = () => {
    setPart({ at: "open" });
    // With less motion there's no walk to watch: straight to the mist. The rest is in the story so far.
    if (still) scene.skip();
    else scene.play(COLD_OPEN);
  };
  const choose = (choice: Choice) => {
    const die = throwDie();
    setPart({ at: "after", choice, die });
    scene.play(endingOf(choice, die));
  };

  return (
    <>
      <Road moment={momentOf(at, scene.now)} sight={ending?.sight ?? []} speaking={speaking} lift={dock} />
      <Stage
        bar={
          <FrontBar onOpenLogin={onOpenLogin} onHost={onHost}>
            {at === "camp" && (
              <Button look="quiet" style={{ height: 48, padding: "0 10px", color: color.chalk, textShadow: shadow.text }} onClick={onOpenLogin}>
                Sign in
              </Button>
            )}
          </FrontBar>
        }
        storyRef={story}
        dockRef={dockRef}
        dock={
          at === "camp" ? (
            <Button look="candle" onClick={start}>
              {CAMP.action}
            </Button>
          ) : at === "open" ? (
            // Holds its place until then, so nobody on the road moves when it comes.
            <Button look="quiet" style={{ alignSelf: "center", height: 48, color: color.chalk, textShadow: shadow.text, visibility: scene.now < SKIP_FROM ? "hidden" : undefined }} onClick={scene.skip}>
              Skip
            </Button>
          ) : at === "turn" ? (
            <Choices first={turn} onChoose={choose} />
          ) : (
            ending && (
              <>
                <Button
                  look="paper"
                  onClick={() => {
                    scene.skip();
                    setPart({ at: "turn" });
                  }}
                >
                  Try another choice
                </Button>
                <Button look="candle" onClick={() => onAnswer(ending.opener)}>
                  {ending.opener === "road" ? "Answer her out loud" : "Answer it out loud"}
                </Button>
              </>
            )
          )
        }
      >
        {at === "camp" ? (
          <h1 style={{ ...styles.h1, fontSize: "clamp(26px,7.2vw,36px)", lineHeight: 1.16, textAlign: "center", textWrap: "balance" }}>{CAMP.line}</h1>
        ) : (
          <>
            <div style={{ display: "flex", justifyContent: "center", alignItems: "center", flexWrap: "wrap", columnGap: 14 }}>
              <h1 style={{ ...styles.meta, fontWeight: 700, color: color.chalk }}>Chapter 2 · {CHAPTERS[1].title}</h1>
              {at !== "open" && (
                <Button look="link" aria-haspopup="dialog" style={{ fontSize: 13, padding: "12px 0", margin: "-12px 0" }} onClick={() => setReading(true)}>
                  the story so far
                </Button>
              )}
            </div>
            <div role="log" aria-label="The story" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {part.at === "after" && (
                <>
                  <Speech who="you">{part.choice.label}</Speech>
                  <Result choice={part.choice} die={part.die} />
                </>
              )}
              {lines.map((l) => (
                <Told key={`${part.at === "after" ? `${part.choice.id}-${part.die}` : "open"}-${l.at}`} line={l} />
              ))}
              {ending && scene.over && (
                <>
                  <Aside>{ending.plainly}</Aside>
                  <Aside>A real turn takes two minutes, on your own time. Bardcast makes the episode.</Aside>
                </>
              )}
            </div>
          </>
        )}
      </Stage>

      {reading && (
        <Dialog label="The story so far" onClose={() => setReading(false)} style={{ width: "min(460px, calc(100vw - 32px))", fontFamily: font.ui }}>
          <div style={{ ...styles.card, display: "flex", flexDirection: "column", gap: 12, maxHeight: "80dvh", overflowY: "auto", boxSizing: "border-box" }}>
            <h2 style={styles.h2}>The story so far</h2>
            <p style={styles.muted}>{CHAPTERS[0].recap}</p>
            {[...COLD_OPEN.lines, ...(ending?.lines ?? [])].map((l) => (
              <p key={l.line} style={{ fontFamily: font.display, fontSize: 17, lineHeight: 1.4, margin: 0 }}>
                {l.who === "narrator" ? l.line : `${CAST[l.who].name}: “${l.line}”`}
              </p>
            ))}
            <Button style={{ alignSelf: "flex-start", flex: "none" }} onClick={() => setReading(false)}>
              Close
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

const endingOf = (choice: Choice, die: number): Ending => (resultOf(die).made ? choice.success : choice.setback);

function Told({ line: { who, line } }: { line: Line }) {
  if (who === "narrator") return <Narration>{line}</Narration>;
  return (
    <Speech who={CAST[who].name} hue={CAST[who].hue}>
      “{line}”
    </Speech>
  );
}

/** Things you could do, on your side. Only here: in a campaign you say what you like. */
function Choices({ first, onChoose }: { first: Ref<HTMLButtonElement>; onChoose: (choice: Choice) => void }) {
  return (
    <div role="group" aria-labelledby="your-turn" style={{ display: "flex", flexDirection: "column", gap: "inherit" }}>
      <h2 id="your-turn" style={{ ...styles.h2, textAlign: "right" }}>
        What do you do?
      </h2>
      {CHOICES.map((c, i) => (
        <Button
          key={c.id}
          ref={i === 0 ? first : undefined}
          look="bare"
          className="bc-choice"
          onClick={() => onChoose(c)}
          style={{ alignSelf: "flex-end", width: "min(100%, 340px)", minHeight: 56, padding: "8px 14px", boxSizing: "border-box", display: "flex", flexDirection: "column", justifyContent: "center", gap: 1, borderRadius: shape.radius.card, border: `1px solid ${color.chalkDim}`, background: color.feltRaised, color: color.chalk, textShadow: "none" }}
        >
          <span style={{ fontSize: 16, fontWeight: 600 }}>{c.label}</span>
          <span style={styles.meta}>
            {c.skill} · you need {DC}
          </span>
        </Button>
      ))}
    </div>
  );
}

function Result({ choice, die }: { choice: Choice; die: number }) {
  const { total, made } = resultOf(die);
  return (
    <div className="bc-from-above" style={{ ...smoked, alignSelf: "center", display: "flex", alignItems: "center", gap: 10 }}>
      <Die value={die} tone={made ? (die === 20 ? "crit" : "success") : "fail"} label="" rotate={-6} />
      <p style={{ ...styles.meta, color: color.chalk }}>
        <strong style={{ fontFamily: font.display, fontWeight: 400, fontSize: 18 }}>{made ? "Success" : "Setback"}</strong> · {choice.skill} {die} + {BONUS} = {total}, needed {DC}
      </p>
    </div>
  );
}

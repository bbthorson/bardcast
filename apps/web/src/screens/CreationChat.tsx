import { AnswerRecorder, Button, HearIt, Notice, SpeakingAs, type Answer } from "@bardcast/app-kit";
import { voice, voiceColor } from "@bardcast/brand";
import { askedByNarrator, LESSONS, openerOf, type Asked, type Creation, type CreationAttribute, type CreationQuestion, type FirstImpression } from "@bardcast/domain";
import { useContext, useLayoutEffect, useMemo, type ReactNode, type Ref } from "react";
import { Dock, Lesson, Pick } from "../components/campaign/Dock.js";
import { Bubble, Name, Quoted } from "../components/campaign/Post.js";
import { unpressed } from "../seal.js";
import { chipLabel, followUp, impressionOf, quotedBy, settledAfter } from "./creationTalk.js";
import { ASKERS } from "./Mist.js";

/** What they can do next, in the place the wax always is. */
export type DockState =
  /** `key` is this question's, and this try at it, so each gets a fresh recorder. */
  | { is: "ask"; key: string; question: CreationQuestion; /** The recording they sent couldn't be made out. */ unheard: boolean }
  /** Nothing to answer yet, and why. */
  | { is: "wait"; say: string; onAnswerAgain?: (() => void) | undefined }
  /** They're asked something else first, in the chat. */
  | { is: "none" };

/**
 * Making a character, as the chat it is (docs/onboarding.md, "The questions teach
 * the chat"): the same bubbles and the same wax as in a campaign, so by the time
 * they walk in they've been using it for a while.
 */
export function CreationChat({
  dockRef,
  dockHeight,
  creation,
  hue,
  dock,
  learned,
  extra,
  error,
  busy,
  hear,
  picking,
  first,
  onAnswer,
  onPick,
  onRefuse,
}: {
  /** From `useDock`, so whoever they're making can stand on it. */
  dockRef: Ref<HTMLElement>;
  dockHeight: number;
  creation: Creation;
  hue: number;
  dock: DockState;
  /** Lessons they've had. Null when we don't know. */
  learned: ReadonlySet<string> | null;
  /** Beside who hears it, over the wax. */
  extra?: { voice?: string | undefined; action?: ReactNode };
  error: string | null;
  busy: boolean;
  /** A link to hear question `turn` asked. */
  hear: (turn: number) => Promise<string>;
  /** They were asked to choose and didn't say clearly. */
  picking?: Asked["options"];
  /** Whatever has to be settled before the next question, and which that is. */
  first?: { is: string; show: ReactNode } | undefined;
  onAnswer: (answer: Answer) => Promise<void>;
  onPick: (value: string) => void;
  onRefuse: (attribute: CreationAttribute) => void;
}) {
  const mine = useContext(SpeakingAs);
  const { turns, asking } = creation;
  const name = creation.name.confirmed;
  const { name: askerName, hue: askerHue, says } = ASKERS[openerOf(turns[0]?.question)];
  const asker = { name: askerName, hue: askerHue, you: false };
  const you = { name: "You", hue, you: true };
  const asked = useMemo(() => {
    const all = asking ? [...turns, asking] : turns;
    // One thing at a time: the next question waits for what comes first.
    return first && all.length > 1 && !turns[all.length - 1]?.reply ? all.slice(0, -1) : all;
  }, [turns, asking, first]);

  // It's between the two of them, so whatever's new is for them to see.
  const newest = `${asked.length} ${turns.at(-1)?.reply?.transcript ?? turns.at(-1)?.reply?.at ?? ""} ${dock.is} ${Boolean(picking)} ${first?.is}`;
  // Braces, because newer browsers give back a promise, which isn't a clean-up.
  useLayoutEffect(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
  }, [newest, dockHeight]);

  return (
    // The wax is nobody's until they've a name. Then it's theirs.
    <SpeakingAs value={name ? mine : unpressed}>
      {/* Room at the end for whoever's walking. */}
      <div role="log" className="flex flex-1 flex-col justify-end gap-3 px-3.5 pt-5 pb-32.5">
        <Bubble who={asker}>
          <Name who={asker} />
          <p className="font-display text-said">Hold on. {says}</p>
        </Bubble>
        {asked.map((turn, i) => {
          const reply = turns[i]?.reply;
          const quoted = quotedBy(asked, i);
          const options = !reply && dock.is === "ask" ? askedByNarrator(turn).options : undefined;
          const impression = i === 0 ? impressionOf(creation) : null;
          return (
            <div key={i} className="contents">
              <Bubble who={asker}>
                {quoted && <Quoted name="You" words={quoted} />}
                <div className="flex min-h-9 flex-wrap items-center gap-2">
                  <HearIt hear={i < turns.length ? () => hear(i) : undefined} tone={voiceColor(askerHue)} />
                  <Name who={asker} />
                </div>
                <p className="font-display text-said text-pretty wrap-anywhere">{turn.question}</p>
                {options && <Options options={options} busy={busy} onPick={onPick} />}
              </Bubble>
              {reply && !reply.unheard && (
                <Bubble who={you}>
                  <Name who={you} />
                  <p className={`text-pretty wrap-anywhere ${reply.transcript ? "text-body" : "text-small text-words-dim"}`}>{reply.transcript ?? "The words are on their way."}</p>
                </Bubble>
              )}
              {impression ? <Impression asker={asker} impression={impression} busy={busy} onRefuse={turns.some((t, n) => n > 0 && t.reply) ? undefined : onRefuse} /> : reply && <Settled found={settledAfter(creation, i)} />}
            </div>
          );
        })}
        {picking && (
          <Bubble who={asker}>
            <Name who={asker} />
            <p className="font-display text-said">I couldn't tell which. You choose.</p>
            <Options options={picking} busy={busy} onPick={onPick} />
          </Bubble>
        )}
        {first?.show}
        {error && dock.is === "none" && (
          <Notice tone="bad" sheet>
            {error}
          </Notice>
        )}
      </div>
      {dock.is !== "none" && (
        <Dock ref={dockRef}>
          {error && (
            <div className="px-4">
              <Notice tone="bad">{error}</Notice>
            </div>
          )}
          {dock.is === "wait" ? (
            <div className="flex min-h-38 flex-col items-center justify-center gap-3 px-4 text-center">
              <p role="status" className="type-muted">
                {dock.say}
              </p>
              {dock.onAnswerAgain && (
                <Button look="tiny" onClick={dock.onAnswerAgain}>
                  Answer again instead
                </Button>
              )}
            </div>
          ) : (
            <Ask key={dock.key} dock={dock} name={name} nth={followUp(asked, asked.length - 1)} learned={learned} ink={voiceColor(hue)} extra={extra} onAnswer={onAnswer} />
          )}
        </Dock>
      )}
    </SpeakingAs>
  );
}

/** The wax, and what's over it: who hears, whether it's their turn, and the one new thing. */
function Ask({
  dock: { question, unheard },
  name,
  nth,
  learned,
  ink,
  extra,
  onAnswer,
}: {
  dock: Extract<DockState, { is: "ask" }>;
  name: string | undefined;
  /** Which follow-up this is, from 1. Undefined for anything else. */
  nth: ReturnType<typeof followUp>;
  learned: ReadonlySet<string> | null;
  ink: string;
  extra: { voice?: string | undefined; action?: ReactNode } | undefined;
  onAnswer: (answer: Answer) => Promise<void>;
}) {
  const turn = nth?.shows === "your_turn";
  return (
    <>
      {nth && name && learned && !learned.has(nth.shows) && <Lesson>{LESSONS[nth.shows].making(name)}</Lesson>}
      {unheard && (
        <div className="px-4">
          <Notice tone="bad">We couldn't make out that recording. Try again, or type it.</Notice>
        </div>
      )}
      <div className="flex min-h-11 items-center gap-3 px-4">
        <div className="flex min-w-0 flex-1 flex-col">
          {turn && <p className="line-clamp-2 font-display text-plain text-pretty">{question.question}</p>}
          <p className="type-small text-note">Only you can hear this. {question.kind === "opener" ? "It doesn't have to be true yet." : extra?.voice}</p>
        </div>
        {extra?.action}
      </div>
      {turn && (
        <div className="flex px-4">
          <Pick on>Your turn</Pick>
        </div>
      )}
      <div className="flex flex-col px-4">
        <AnswerRecorder
          label={!name ? voice.talkAsYourself : turn ? voice.answerAs(name) : voice.talkAs(name)}
          typing={{ ink, ready: unheard, hint: extra?.voice ? "Typed answers count for who they are, but not for your voice." : undefined }}
          onSend={onAnswer}
        />
      </div>
    </>
  );
}

function Options({ options, busy, onPick }: { options: NonNullable<Asked["options"]>; busy: boolean; onPick: (value: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2 pt-1">
      {options.map((o) => (
        <Button key={o.value} look="tiny" disabled={busy} onClick={() => onPick(o.value)}>
          {o.label}
        </Button>
      ))}
    </div>
  );
}

/** What an answer settled, as it happens. Shown, not hidden: the card is where it changes. */
function Settled({ found }: { found: string[] }) {
  if (!found.length) return null;
  return (
    <p className="flex flex-wrap justify-center gap-1.5">
      {found.map((label) => (
        <span key={label} className="rounded-bubble px-2.5 py-0.5 text-note glass">
          {label}
        </span>
      ))}
    </p>
  );
}

/** The first thing the voice says once it can see them: what it makes of them. */
function Impression({ asker, impression: { trait }, busy, onRefuse }: { asker: { name: string; hue: number; you: boolean }; impression: FirstImpression; busy: boolean; /** Until they've answered something else. After that it's changed on the card. */ onRefuse: ((attribute: CreationAttribute) => void) | undefined }) {
  return (
    <Bubble who={asker}>
      <Name who={asker} />
      <p className="font-display text-said text-pretty">{trait ? `There you are. ${trait.line}` : "I can't make you out yet. That's all right. Neither can you."}</p>
      {trait && (
        <div className="flex flex-wrap items-center gap-3">
          <span className="type-small">
            So far: <strong className="text-words">{chipLabel(trait.attribute, trait.value)}</strong>
          </span>
          {onRefuse && (
            <Button look="tiny" disabled={busy} onClick={() => onRefuse(trait.attribute)}>
              That's not me
            </Button>
          )}
        </div>
      )}
    </Bubble>
  );
}

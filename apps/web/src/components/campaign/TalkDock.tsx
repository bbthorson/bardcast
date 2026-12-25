import { AnswerRecorder, Button, SealMark } from "@bardcast/app-kit";
import { voice, type Seal } from "@bardcast/brand";
import { HEARD_BY_LINE, type PromptWithAnswers } from "@bardcast/domain";
import type { Ref } from "react";
import { hush } from "../../sound.js";

/** What the button does if you talk now. */
export type Target =
  | { is: "turn"; prompt: PromptWithAnswers }
  /** `name` is who or what it answers, for the button. */
  | { is: "reply"; under: string; to?: string | undefined; name: string }
  | { is: "secret" };

export const targetKey = (t: Target): string => (t.is === "turn" ? `turn ${t.prompt.antiphonyPromptUri}` : t.is === "reply" ? `reply ${t.under} ${t.to ?? ""}` : "secret");

/** What else it could do, in a word or two. */
const short = (t: Target): string => (t.is === "turn" ? "Your turn" : t.is === "reply" ? (t.name === "the table" ? "The table" : `Reply to ${t.name === "your DM" ? "DM" : t.name}`) : "A secret");

/**
 * Always at the bottom, and always works: on your turn it takes your turn, and
 * the rest of the time it answers the newest message. It says which before
 * anyone speaks. The wax is this screen's one candle.
 */
export function TalkDock({
  ref,
  target,
  others,
  about,
  round,
  character,
  pressed,
  below,
  busy,
  onBelow,
  onTarget,
  onBusy,
  onSend,
}: {
  ref?: Ref<HTMLElement>;
  target: Target;
  others: Target[];
  /** What a reply answers, in a few of its words. */
  about: string | undefined;
  /** Goes up each time something's sent, for a fresh recorder. */
  round: number;
  /** Who they play here. Undefined until they've brought someone. */
  character: string | undefined;
  /** The seal their answer has just made, the first time. */
  pressed: Seal | null;
  /** Something new has arrived further down than they've read. */
  below: boolean;
  busy: boolean;
  onBelow: () => void;
  onTarget: (target: Target) => void;
  onBusy: (busy: boolean) => void;
  /** Null on the sample campaign, where there's nobody to send it to. */
  onSend: ((target: Target, audio: Blob, note: string) => Promise<void>) | null;
}) {
  const turn = target.is === "turn" ? target.prompt : null;
  return (
    <section ref={ref} aria-label="Talk" className="surface-felt sticky bottom-0 z-2 flex flex-col gap-2 border-t border-felt-line px-5 pt-3 bc-talk">
      {below && !busy && (
        <Button look="paper" className="absolute -top-13 self-center" onClick={onBelow}>
          New messages ↓
        </Button>
      )}
      {pressed && !busy && (
        <div role="status" className="flex items-center gap-3">
          <SealMark seal={pressed} size={44} />
          <p className="type-small">That answer pressed your seal: the shape of your voice, and nothing you said. You can make a new one under You.</p>
        </div>
      )}
      {turn && (
        <div className="flex flex-col gap-0.5">
          <p className="line-clamp-2 font-display text-plain text-pretty">{turn.title}</p>
          {/* Said before recording, not after: who will hear this. */}
          {turn.heardBy && <p className="type-small">{HEARD_BY_LINE[turn.heardBy]}</p>}
        </div>
      )}
      {target.is === "reply" && (
        <div className="flex flex-col gap-0.5">
          {about && <p className="truncate font-display text-plain">{about}</p>}
          <p className="type-small">Everyone in the campaign hears this. It's you talking, so it stays out of the story.</p>
        </div>
      )}
      {target.is === "secret" && (
        <p className="type-small">Something your character knows, wants or did. Only your DM will hear this recording. They may work it into the story, where everyone will hear it, or leave it.</p>
      )}
      {onSend ? (
        <AnswerRecorder
          key={`${round} ${targetKey(target)}`}
          label={target.is === "turn" ? (character ? voice.answerAs(character) : "Take your turn") : target.is === "secret" ? "Tell your DM a secret" : target.name === "the table" ? "Talk to the table" : `Reply to ${target.name}`}
          sendLabel={target.is === "secret" ? "Send to your DM" : "Send"}
          withNote={target.is === "turn"}
          onBusy={(on) => {
            if (on) hush();
            onBusy(on);
          }}
          onSend={async ({ audio, text }) => {
            if (audio) await onSend(target, audio, text ?? "");
          }}
        />
      ) : (
        <p className="type-muted">This is a sample campaign. Join or start your own to talk in it.</p>
      )}
      {onSend && others.length > 0 && (
        // Holds its place while they talk, or the wax would move from under their thumb and never hear them let go.
        <div className={`-mx-1 flex flex-wrap gap-1.5 ${busy ? "invisible" : ""}`}>
          {others.map((t) => (
            <Button key={targetKey(t)} look="tiny" onClick={() => onTarget(t)}>
              {short(t)}
            </Button>
          ))}
        </div>
      )}
    </section>
  );
}

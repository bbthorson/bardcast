import { AnswerRecorder, Button, SealMark } from "@bardcast/app-kit";
import { voice, type Seal } from "@bardcast/brand";
import { HEARD_BY_LINE, type PromptWithAnswers } from "@bardcast/domain";
import type { Ref } from "react";
import { hush } from "../../sound.js";

/** What the button does if you talk now. */
export type Target =
  | { is: "turn"; prompt: PromptWithAnswers }
  /** `name` is who or what it answers, for the button. */
  | { is: "reply"; under: string; to?: string | undefined; name: string; /** On the path, so it's their character replying. */ path?: boolean }
  /** A post of its own on the path, to everyone or to one of them. */
  | { is: "path"; asks?: string | undefined }
  | { is: "secret" };

export const targetKey = (t: Target): string => (t.is === "turn" ? `turn ${t.prompt.antiphonyPromptUri}` : t.is === "path" ? "path" : t.is === "reply" ? `reply ${t.under} ${t.to ?? ""}` : "secret");

/** What else it could do, in a word or two. */
const short = (t: Target): string => (t.is === "turn" ? "Your turn" : t.is === "path" ? "The path" : t.is === "reply" ? (t.name === "the table" ? "The table" : `Reply to ${t.name === "your DM" ? "DM" : t.name}`) : "A secret");

/** What the wax says: where it goes, and who's talking. */
function labelOf(t: Target, character: string | undefined): string {
  if (t.is === "secret") return "Tell your DM a secret";
  if (t.is === "turn") return character ? voice.answerAs(character) : "Take your turn";
  if (t.is === "path") return character ? voice.sayAs(character) : "Say it to the party";
  if (t.name === "the table") return voice.sayAtTable;
  return t.path && character ? voice.replyAs(character, t.name) : `Reply to ${t.name}`;
}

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
  companions,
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
  /** Who else is on the path, to say something to. */
  companions: { did: string; name: string }[];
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
  const inCharacter = target.is === "path" || (target.is === "reply" && target.path === true);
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
          <p className="type-small">
            Everyone in the campaign hears this. {inCharacter ? (character ? `It's ${character} talking, so it can end up in the story.` : "It's you talking, as the DM.") : "It's you talking, so it stays out of the story."}
          </p>
        </div>
      )}
      {target.is === "path" && (
        // Holds its place while they talk, as below.
        <div className={`flex flex-col gap-2 ${busy ? "invisible" : ""}`}>
          <p className="type-small">{character ? `Everyone in the campaign hears this. It's ${character} talking, so it can end up in the story.` : "Give them something to talk about. Everyone hears it, and nobody has to answer."}</p>
          {companions.length > 0 && (
            <div role="group" aria-label="Who you're saying it to" className="flex flex-wrap items-center gap-1.5">
              {[{ did: undefined, name: "Everyone" }, ...companions].map(({ did, name }) => (
                <Button key={name + (did ?? "")} look="bare" aria-pressed={target.asks === did} className={`min-h-9 rounded-chip px-2.5 py-1 text-note ${target.asks === did ? "bg-chalk text-felt" : "border border-felt-worn text-chalk"}`} onClick={() => onTarget({ is: "path", asks: did })}>
                  {name}
                </Button>
              ))}
            </div>
          )}
        </div>
      )}
      {target.is === "secret" && (
        <p className="type-small">Something your character knows, wants or did. Only your DM will hear this recording. They may work it into the story, where everyone will hear it, or leave it.</p>
      )}
      {onSend ? (
        <AnswerRecorder
          key={`${round} ${targetKey(target)}`}
          label={labelOf(target, character)}
          sendLabel={target.is === "secret" ? "Send to your DM" : "Send"}
          withNote={target.is === "turn"}
          // What's asked of them, and what they're trusting the DM with, they hear back first.
          quick={target.is === "path" || target.is === "reply"}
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

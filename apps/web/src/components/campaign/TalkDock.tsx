import { AnswerRecorder, Button, SealMark } from "@bardcast/app-kit";
import { voice, type Seal } from "@bardcast/brand";
import { HEARD_BY_LINE, type PromptWithAnswers } from "@bardcast/domain";
import type { ReactNode, Ref } from "react";
import { hush } from "../../sound.js";

/** What the button does if you talk now. */
export type Target =
  | { is: "turn"; prompt: PromptWithAnswers }
  /** Answering something somebody said. `self` is as themselves, which is all they can be off the path. */
  | { is: "reply"; under: string; to?: string | undefined; /** Whoever said it. */ by?: string | undefined; name: string; path: boolean; self: boolean }
  /** On the path, to everyone or put to one of them. */
  | { is: "path"; asks?: string | undefined }
  /** To everyone, as themselves. */
  | { is: "table" }
  | { is: "secret" };

export const targetKey = (t: Target): string =>
  t.is === "turn" ? `turn ${t.prompt.antiphonyPromptUri}` : t.is === "path" ? `path ${t.asks ?? ""}` : t.is === "reply" ? `reply ${t.under} ${t.to ?? ""} ${t.self}` : t.is;

/** What the wax says: only ever who's talking. Who hears it is above. */
function labelOf(t: Target, character: string | undefined): string {
  if (t.is === "secret") return "Tell only your DM";
  if (t.is === "turn") return character ? voice.answerAs(character) : "Take your turn";
  if (t.is === "table" || (t.is === "reply" && t.self)) return voice.talkAsYourself;
  return character ? voice.talkAs(character) : "Talk as the DM";
}

/** Who will hear it and what it's for, said before anyone speaks. */
function hearsOf(t: Target, character: string | undefined, nameOf: (did: string) => string): string {
  if (t.is === "secret") return "Only your DM will hear this. They may work it into the story, where everyone will hear it, or leave it.";
  if (t.is === "turn") return t.prompt.heardBy ? HEARD_BY_LINE[t.prompt.heardBy] : "";
  if (t.is === "table" || (t.is === "reply" && t.self)) return "Everyone hears this. It stays out of the story.";
  const put = t.is === "path" && t.asks ? ` You're asking ${nameOf(t.asks)}.` : "";
  return `Everyone hears this${character ? ", and it can go in the story" : ""}.${put}`;
}

function Pick({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Button look="bare" aria-pressed={on} onClick={onClick} className={`min-h-11 flex-none rounded-bubble px-3.5 text-label ${on ? "bg-words text-ground" : "border border-ground-faint text-words"}`}>
      {children}
    </Button>
  );
}

/**
 * Always at the bottom, and the wax is always in the same place in it: who it's
 * going to is chosen above, and changing that never moves the wax. It says who
 * will hear before anyone speaks. The wax is this screen's one candle.
 */
export function TalkDock({
  ref,
  target,
  waiting,
  about,
  round,
  character,
  companions,
  onPath,
  mayTell,
  pressed,
  below,
  busy,
  party,
  onBelow,
  onTarget,
  onBusy,
  onSend,
}: {
  ref?: Ref<HTMLElement>;
  target: Target;
  /** The question that's waiting on them. */
  waiting: Target | null;
  /** What a reply answers, in a few of its words. */
  about: string | undefined;
  /** Goes up each time something's sent, for a fresh recorder. */
  round: number;
  /** Who they play here. Undefined until they've brought someone. */
  character: string | undefined;
  /** Who else there is to say something to. */
  companions: { did: string; name: string }[];
  /** They can talk on the path: as their character, or as the DM. */
  onPath: boolean;
  /** There's a DM to tell something in private. */
  mayTell: boolean;
  /** The seal their answer has just made, the first time. */
  pressed: Seal | null;
  /** Something new has arrived further down than they've read. */
  below: boolean;
  busy: boolean;
  /** Whoever's on the road stands on top of it. */
  party: ReactNode;
  onBelow: () => void;
  onTarget: (target: Target) => void;
  onBusy: (busy: boolean) => void;
  /** Null on the sample campaign, where there's nobody to send it to. */
  onSend: ((target: Target, audio: Blob, note: string) => Promise<void>) | null;
}) {
  const everyone: Target = onPath ? { is: "path" } : { is: "table" };
  const self = target.is === "table" || (target.is === "reply" && target.self);
  /** The same thing, said as whoever they aren't being now. */
  const other: Target | null = !onPath ? null : target.is === "table" ? { is: "path" } : target.is === "path" ? { is: "table" } : target.is === "reply" && target.path ? { ...target, self: !target.self } : null;
  const nameOf = (did: string) => companions.find((c) => c.did === did)?.name ?? "them";
  // A reply goes to whoever said it. Someone it can't be put to any more is still named in the line above.
  const to = target.is === "path" ? target.asks : target.is === "reply" ? target.by : undefined;
  return (
    <section ref={ref} aria-label="Talk" className="pointer-events-none sticky bottom-0 z-2 flex flex-col">
      {below && !busy && (
        <Button look="sheet" className="pointer-events-auto mb-2 self-center" onClick={onBelow}>
          New messages ↓
        </Button>
      )}
      {/* What they've scrolled back to goes dark behind the party, or its words would show through them. */}
      {party && <div className="flex flex-col bg-linear-to-t from-ground to-transparent">{party}</div>}
      <div className="surface-ground pointer-events-auto flex flex-col gap-2 border-t border-ground-line pt-2.5 bc-talk">
        {pressed && !busy && (
          <div role="status" className="flex items-center gap-3 px-4">
            <SealMark seal={pressed} size={44} />
            <p className="type-small">That answer pressed your seal: the shape of your voice, and nothing you said. You can make a new one under You.</p>
          </div>
        )}
        {/* It all holds its place while they talk, or the wax would move from under their thumb and never hear them let go. */}
        <div className={`flex min-h-11 items-center gap-3 px-4 ${busy && target.is !== "turn" ? "invisible" : ""}`}>
          <div className="flex min-w-0 flex-1 flex-col">
            {target.is === "turn" && <p className="line-clamp-2 font-display text-plain text-pretty">{target.prompt.title}</p>}
            {target.is === "reply" && (
              <p className="truncate text-small">
                Replying to {target.name}
                {about && `: “${about}”`}
              </p>
            )}
            <p className="type-small text-note">{hearsOf(target, character, nameOf)}</p>
          </div>
          {onSend && other && (
            <Button look="tiny" className="flex-none" aria-label={self ? (character ? voice.talkAs(character) : "Talk as the DM") : voice.talkAsYourself} onClick={() => onTarget(other)}>
              As {self ? (character ?? "the DM") : "yourself"}
            </Button>
          )}
        </div>
        {onSend && (
          <div role="group" aria-label="Who it's going to" className={`flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] ${busy ? "invisible" : ""}`}>
            {waiting && (
              <Pick on={target.is === "turn"} onClick={() => onTarget(waiting)}>
                Your turn
              </Pick>
            )}
            <Pick on={(target.is === "path" && !target.asks) || target.is === "table"} onClick={() => onTarget(everyone)}>
              Everyone
            </Pick>
            {companions.map(({ did, name }) =>
              onPath || to === did ? (
                <Pick key={did} on={to === did} onClick={() => to !== did && onTarget({ is: "path", asks: did })}>
                  {name}
                </Pick>
              ) : null,
            )}
            {mayTell && (
              <Pick on={target.is === "secret"} onClick={() => onTarget({ is: "secret" })}>
                Only your DM
              </Pick>
            )}
          </div>
        )}
        <div className="flex flex-col px-4">
          {onSend ? (
            <AnswerRecorder
              key={`${round} ${targetKey(target)}`}
              label={labelOf(target, character)}
              sendLabel={target.is === "secret" ? "Send to your DM" : "Send"}
              withNote={target.is === "turn"}
              // What's asked of them, and what they're trusting the DM with, they hear back first.
              quick={target.is !== "turn" && target.is !== "secret"}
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
        </div>
      </div>
    </section>
  );
}

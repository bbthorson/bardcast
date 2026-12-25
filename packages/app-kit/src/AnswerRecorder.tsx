import { useAudioRecorder } from "@antiphony/capture-kit";
import { pressInto } from "@bardcast/brand";
import { MAX_AUDIO_DURATION_MS } from "@bardcast/domain";
import { useContext, useEffect, useRef, useState } from "react";
import { Button } from "./Button.js";
import { useReportMicrophone } from "./failures.js";
import { Notice } from "./Notice.js";
import { SealMark, SpeakingAs } from "./Seal.js";
import { Sheet } from "./surfaces.js";
import { finishedCut, useLevels, WaxKey } from "./WaxKey.js";

const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

const row = "flex flex-wrap items-center gap-3";
const stack = "flex flex-col gap-2.5";

/** What a player gives back: a recording (perhaps with a line of text), or words they typed. */
export type Answer = { audio: Blob; text?: string } | { audio?: undefined; text: string };

export interface AnswerRecorderProps {
  /** What starts it. */
  label?: string;
  sendLabel?: string;
  /**
   * They may type if they really can't talk: a character is only as good as the voice we've heard, so it's a
   * question away unless the microphone won't open or `ready` says a recording has already let them down.
   * `hint` says what typing doesn't do; `ink` is the colour their words are in.
   */
  typing?: { hint?: string | undefined; ink?: string; ready?: boolean } | undefined;
  /** Offer a line of text to go with the recording. */
  withNote?: boolean;
  /**
   * Throw to say it didn't go. The recording is kept either way, so nobody has to
   * say it twice: whoever shows this takes it down once the answer is in.
   */
  onSend: (answer: Answer) => Promise<void>;
  onCancel?: (() => void) | undefined;
  /** They've started, or have something they haven't sent: leave this where it is until they're done. */
  onBusy?: ((busy: boolean) => void) | undefined;
  /** Straight on the woods, in the middle, with the question on a card of its own above (`QuestionSheet`'s `apart`). */
  apart?: boolean;
}

/** Answering, wherever a player is asked something: record, listen back, send. */
export function AnswerRecorder({ label = "Answer out loud", sendLabel = "Send answer", typing, withNote = false, onSend, onCancel, onBusy, apart = false }: AnswerRecorderProps) {
  const recorder = useAudioRecorder({ maxDurationMs: MAX_AUDIO_DURATION_MS, analyser: true, fftSize: 4096 });
  useReportMicrophone(recorder);
  const levels = useLevels(recorder.analyser);
  const [byHand, setByHand] = useState(false);
  const [quiet, setQuiet] = useState(false);
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  async function send(answer: Answer) {
    if (sending) return;
    setSending(true);
    setFailed(null);
    try {
      await onSend(answer);
    } catch (err) {
      setFailed(err instanceof Error ? err.message : "We couldn't send that. Try again.");
    } finally {
      setSending(false);
    }
  }

  const tellBusy = useRef(onBusy);
  useEffect(() => {
    tellBusy.current = onBusy;
  }, [onBusy]);
  const busy = byHand || (recorder.status !== "idle" && recorder.status !== "error");
  useEffect(() => tellBusy.current?.(busy), [busy]);

  const speaking = useContext(SpeakingAs);

  const problem = failed && (
    <Notice tone="bad" sheet={apart && !byHand}>
      {failed}
    </Notice>
  );
  const cancel = onCancel && (
    <Button look="quiet" disabled={sending} onClick={onCancel}>
      Cancel
    </Button>
  );

  if (byHand && typing) {
    const words = (
      <div className={stack}>
        <textarea
          aria-label="Your answer"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={4}
          placeholder="Say it how they'd say it."
          className="field h-auto resize-y p-3"
          style={{ color: typing.ink }}
        />
        {typing.hint && <p className="type-small">{typing.hint}</p>}
        {problem}
        <div className={row}>
          <Button look="candle" disabled={sending || !text.trim()} onClick={() => void send({ text: text.trim() })}>
            {sending ? "Sending…" : sendLabel}
          </Button>
          <Button look="quiet" disabled={sending} onClick={() => setByHand(false)}>
            Speak instead
          </Button>
        </div>
      </div>
    );
    return apart ? <Sheet>{words}</Sheet> : words;
  }

  if (recorder.status === "recorded" && recorder.recording) {
    const { blob, previewUrl } = recorder.recording;
    // Only ever on this screen: what's said to the DM alone makes one too (docs/brand.md, "Voice seals").
    const shape = finishedCut(levels);
    return (
      <div className={stack}>
        <div className={`flex items-center gap-3 ${apart ? "flex-col" : ""}`}>
          {speaking && shape && <SealMark seal={pressInto(speaking, shape)} size={apart ? 92 : 64} rotate={-7} label="The seal this answer made" />}
          <audio src={previewUrl} controls aria-label="Your answer" className={apart ? "w-full" : "min-w-0 flex-1"} />
        </div>
        {withNote && (
          <input type="text" aria-label="Note to go with your answer (optional)" placeholder="Add a note (optional)" value={note} onChange={(e) => setNote(e.target.value)} disabled={sending} className="field" />
        )}
        {problem}
        <div className={apart ? stack : row}>
          <Button look="candle" disabled={sending} onClick={() => void send({ audio: blob, ...(note.trim() ? { text: note.trim() } : {}) })}>
            {sending ? "Sending…" : sendLabel}
          </Button>
          <Button look={apart ? "quietWoods" : "quiet"} disabled={sending} onClick={recorder.reset}>
            Record again
          </Button>
          {cancel}
        </div>
      </div>
    );
  }

  const recording = recorder.status === "recording";
  const broken = recorder.status === "error";
  const or = typing ? "type this one" : "try on your phone";
  const typeThis = (
    <Button look={apart ? "paper" : "compact"} className={apart ? "self-center" : "self-start"} onClick={() => setByHand(true)}>
      Type this one
    </Button>
  );
  return (
    <div className={stack}>
      {/* The same element throughout, or letting go of it would never be heard. */}
      <WaxKey
        wax={speaking}
        levels={levels}
        recording={recording}
        elapsedMs={recorder.elapsedMs}
        maxMs={MAX_AUDIO_DURATION_MS}
        label={label}
        time={`${clock(recorder.elapsedMs)} of ${clock(MAX_AUDIO_DURATION_MS)}`}
        onStart={recorder.start}
        onStop={recorder.stop}
        apart={apart}
      />
      {broken && (
        <Notice tone="bad" sheet={apart}>
          {recorder.errorKind === "permission-denied"
            ? `Your browser said no to the microphone. Allow it in your settings, or ${or}.`
            : recorder.errorKind === "no-device"
              ? `There's no microphone here. Plug one in, or ${or}.`
              : `The microphone wouldn't open. Try again, or ${or}.`}
        </Notice>
      )}
      {quiet && !broken && !typing?.ready && !recording && (
        <p className={`type-small ${apart ? "text-center text-on" : ""}`}>
          Out loud is best: it's how your character gets your voice. If you can't right now, type this one.
        </p>
      )}
      {typing && (broken || typing.ready || quiet) && !recording && typeThis}
      {((typing && !broken && !typing.ready && !quiet) || cancel) && (
        // Holds its place while they talk, so nothing moves under their thumb.
        <div className={`${row} -mt-1.5 -mb-2.5 ${apart ? "justify-center" : ""} ${recording ? "invisible" : ""}`}>
          {typing && !broken && !typing.ready && !quiet && (
            <Button look={apart ? "quietWoods" : "quiet"} className="px-1 text-label" onClick={() => setQuiet(true)}>
              Can't talk right now?
            </Button>
          )}
          {cancel}
        </div>
      )}
    </div>
  );
}

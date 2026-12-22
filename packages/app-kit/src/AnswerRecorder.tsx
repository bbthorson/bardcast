import { useAudioRecorder } from "@antiphony/capture-kit";
import { color, on } from "@bardcast/brand";
import { MAX_AUDIO_DURATION_MS } from "@bardcast/domain";
import { useState, type CSSProperties } from "react";
import { buttons } from "./buttons.js";
import { useReportMicrophone } from "./failures.js";
import { input } from "./surfaces.js";

const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

const row: CSSProperties = { display: "flex", gap: 12, flexWrap: "wrap" };
const stack: CSSProperties = { display: "flex", flexDirection: "column", gap: 10 };
const small: CSSProperties = { color: on.dim, fontSize: 14, lineHeight: 1.45, margin: 0 };

/** What a player gives back: a recording (perhaps with a line of text), or words they typed. */
export type Answer = { audio: Blob; text?: string } | { audio?: undefined; text: string };

export interface AnswerRecorderProps {
  /** What starts it. */
  label?: string;
  sendLabel?: string;
  /** They may type instead. `hint` says what typing doesn't do; `ink` is the colour their words are in. */
  typing?: { hint?: string | undefined; ink?: string } | undefined;
  /** Offer a line of text to go with the recording. */
  withNote?: boolean;
  /**
   * Throw to say it didn't go. The recording is kept either way, so nobody has to
   * say it twice: whoever shows this takes it down once the answer is in.
   */
  onSend: (answer: Answer) => Promise<void>;
  onCancel?: (() => void) | undefined;
}

/** Answering, wherever a player is asked something: record, listen back, send. */
export function AnswerRecorder({ label = "Answer out loud", sendLabel = "Send answer", typing, withNote = false, onSend, onCancel }: AnswerRecorderProps) {
  const recorder = useAudioRecorder({ maxDurationMs: MAX_AUDIO_DURATION_MS });
  useReportMicrophone(recorder);
  const [byHand, setByHand] = useState(false);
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

  const problem = failed && (
    <p role="alert" style={{ ...small, color: on.bad }}>
      {failed}
    </p>
  );
  const cancel = onCancel && (
    <button type="button" style={buttons.quiet} disabled={sending} onClick={onCancel}>
      Cancel
    </button>
  );

  if (byHand && typing) {
    return (
      <div style={stack}>
        <textarea
          aria-label="Your answer"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={4}
          placeholder="Say it how they'd say it."
          style={{ ...input, height: "auto", padding: 12, resize: "vertical", ...(typing.ink ? { color: typing.ink } : {}) }}
        />
        {typing.hint && <p style={small}>{typing.hint}</p>}
        {problem}
        <div style={row}>
          <button type="button" style={buttons.candle} disabled={sending || !text.trim()} onClick={() => void send({ text: text.trim() })}>
            {sending ? "Sending…" : sendLabel}
          </button>
          <button type="button" style={buttons.quiet} disabled={sending} onClick={() => setByHand(false)}>
            Speak instead
          </button>
        </div>
      </div>
    );
  }

  if (recorder.status === "recording") {
    return (
      <div style={row}>
        <button type="button" style={{ ...buttons.candle, background: color.hearth, color: color.chalk }} onClick={recorder.stop}>
          <span aria-hidden>■</span> Stop · {clock(recorder.elapsedMs)} of {clock(MAX_AUDIO_DURATION_MS)}
        </button>
      </div>
    );
  }

  if (recorder.status === "recorded" && recorder.recording) {
    const { blob, previewUrl } = recorder.recording;
    return (
      <div style={stack}>
        <audio src={previewUrl} controls aria-label="Your answer" style={{ width: "100%" }} />
        {withNote && (
          <input type="text" aria-label="Note to go with your answer (optional)" placeholder="Add a note (optional)" value={note} onChange={(e) => setNote(e.target.value)} disabled={sending} style={input} />
        )}
        {problem}
        <div style={row}>
          <button type="button" style={buttons.candle} disabled={sending} onClick={() => void send({ audio: blob, ...(note.trim() ? { text: note.trim() } : {}) })}>
            {sending ? "Sending…" : sendLabel}
          </button>
          <button type="button" style={buttons.quiet} disabled={sending} onClick={recorder.reset}>
            Record again
          </button>
          {cancel}
        </div>
      </div>
    );
  }

  const or = typing ? "type instead" : "try on your phone";
  return (
    <div style={stack}>
      <div style={row}>
        <button type="button" style={buttons.candle} onClick={() => void recorder.start()}>
          <span aria-hidden>●</span> {label}
        </button>
        {typing && (
          <button type="button" style={buttons.quiet} onClick={() => setByHand(true)}>
            Type instead
          </button>
        )}
        {cancel}
      </div>
      {recorder.status === "error" && (
        <p role="alert" style={{ ...small, color: on.bad }}>
          {recorder.errorKind === "permission-denied"
            ? `Your browser said no to the microphone. Allow it in your settings, or ${or}.`
            : recorder.errorKind === "no-device"
              ? `There's no microphone here. Plug one in, or ${or}.`
              : `The microphone wouldn't open. Try again, or ${or}.`}
        </p>
      )}
    </div>
  );
}

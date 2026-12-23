import { useAudioRecorder } from "@antiphony/capture-kit";
import { pressInto } from "@bardcast/brand";
import { MAX_AUDIO_DURATION_MS } from "@bardcast/domain";
import { useContext, useState, type CSSProperties } from "react";
import { Button } from "./Button.js";
import { useReportMicrophone } from "./failures.js";
import { Notice } from "./Notice.js";
import { SealMark, SpeakingAs } from "./Seal.js";
import { input } from "./surfaces.js";
import { text as type } from "./text.js";
import { finishedCut, useLevels, WaxKey } from "./WaxKey.js";

const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

const row: CSSProperties = { display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" };
const stack: CSSProperties = { display: "flex", flexDirection: "column", gap: 10 };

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
  const recorder = useAudioRecorder({ maxDurationMs: MAX_AUDIO_DURATION_MS, analyser: true, fftSize: 4096 });
  useReportMicrophone(recorder);
  const levels = useLevels(recorder.analyser);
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

  const speaking = useContext(SpeakingAs);

  const problem = failed && <Notice tone="bad">{failed}</Notice>;
  const cancel = onCancel && (
    <Button look="quiet" disabled={sending} onClick={onCancel}>
      Cancel
    </Button>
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
        {typing.hint && <p style={type.small}>{typing.hint}</p>}
        {problem}
        <div style={row}>
          <Button look="candle" disabled={sending || !text.trim()} onClick={() => void send({ text: text.trim() })}>
            {sending ? "Sending…" : sendLabel}
          </Button>
          <Button look="quiet" disabled={sending} onClick={() => setByHand(false)}>
            Speak instead
          </Button>
        </div>
      </div>
    );
  }

  if (recorder.status === "recorded" && recorder.recording) {
    const { blob, previewUrl } = recorder.recording;
    // Only ever on this screen: what's said to the DM alone makes one too (docs/brand.md, "Voice seals").
    const shape = finishedCut(levels);
    return (
      <div style={stack}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          {speaking && shape && <SealMark seal={pressInto(speaking, shape)} size={64} rotate={-7} label="The seal this answer made" />}
          <audio src={previewUrl} controls aria-label="Your answer" style={{ flex: "1 1 0", minWidth: 0 }} />
        </div>
        {withNote && (
          <input type="text" aria-label="Note to go with your answer (optional)" placeholder="Add a note (optional)" value={note} onChange={(e) => setNote(e.target.value)} disabled={sending} style={input} />
        )}
        {problem}
        <div style={row}>
          <Button look="candle" disabled={sending} onClick={() => void send({ audio: blob, ...(note.trim() ? { text: note.trim() } : {}) })}>
            {sending ? "Sending…" : sendLabel}
          </Button>
          <Button look="quiet" disabled={sending} onClick={recorder.reset}>
            Record again
          </Button>
          {cancel}
        </div>
      </div>
    );
  }

  const recording = recorder.status === "recording";
  const or = typing ? "type instead" : "try on your phone";
  return (
    <div style={stack}>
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
      />
      {(typing || cancel) && (
        // Holds its place while they talk, so nothing moves under their thumb.
        <div style={{ ...row, margin: "-6px 0 -10px", visibility: recording ? "hidden" : undefined }}>
          {typing && (
            <Button look="quiet" style={{ padding: "0 4px" }} onClick={() => setByHand(true)}>
              Type instead
            </Button>
          )}
          {cancel}
        </div>
      )}
      {recorder.status === "error" && (
        <Notice tone="bad">
          {recorder.errorKind === "permission-denied"
            ? `Your browser said no to the microphone. Allow it in your settings, or ${or}.`
            : recorder.errorKind === "no-device"
              ? `There's no microphone here. Plug one in, or ${or}.`
              : `The microphone wouldn't open. Try again, or ${or}.`}
        </Notice>
      )}
    </div>
  );
}

import { useAudioRecorder } from "@antiphony/capture-kit";
import { useReportMicrophone } from "@bardcast/app-kit";
import { color } from "@bardcast/brand";
import { MAX_AUDIO_DURATION_MS } from "@bardcast/domain";
import { useEffect, useMemo, useState } from "react";
import { styles } from "../../ui.js";

const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

export function InlineRecorder({
  label,
  sendLabel,
  withNote = false,
  submit,
  onCancel,
  onSent,
}: {
  label: string;
  sendLabel: string;
  /** Offer a line of text to go with the recording. */
  withNote?: boolean;
  /** Null on the sample campaign, where there's nobody to send it to. */
  submit: ((audio: Blob, note: string) => Promise<void>) | null;
  onCancel: () => void;
  onSent: () => void;
}) {
  const { status, elapsedMs, start, stop, recording, reset, error, errorKind } = useAudioRecorder({
    maxDurationMs: MAX_AUDIO_DURATION_MS,
  });
  useReportMicrophone({ error, errorKind });
  const blob = recording?.blob;
  const previewUrl = useMemo(() => (blob ? URL.createObjectURL(blob) : null), [blob]);
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  useEffect(() => {
    if (!previewUrl) return;
    return () => {
      URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  if (!submit) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <p style={{ ...styles.muted, margin: 0 }}>
          This is a sample campaign. Join or start your own to record an answer.
        </p>
        <button style={styles.secondary} onClick={onCancel}>Close</button>
      </div>
    );
  }

  async function send() {
    if (!blob || !submit || sending) return;
    setSending(true);
    setSendError(null);
    try {
      await submit(blob, note.trim());
      reset();
      onSent();
    } catch (err) {
      setSendError(err instanceof Error ? err.message : "Could not send your reply.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, borderTop: `1px solid ${color.feltLine}`, paddingTop: 12 }}>
      {error && status === "error" && (
        <p style={{ color: color.hearthSoft, fontSize: 13, margin: 0 }}>
          {errorKind === "permission-denied"
            ? "Microphone access was denied. Allow microphone permissions in your browser to answer out loud."
            : error}
        </p>
      )}
      {sendError && <p style={{ color: color.hearthSoft, fontSize: 13, margin: 0 }}>{sendError}</p>}

      {status === "recording" ? (
        <button
          style={{ ...styles.candle, background: color.hearth, color: color.chalk }}
          onClick={stop}
        >
          Stop · {clock(elapsedMs)} of {clock(MAX_AUDIO_DURATION_MS)}
        </button>
      ) : (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button style={blob ? styles.secondary : styles.candle} onClick={start} disabled={sending}>
            {blob ? "Record again" : label}
          </button>
          <button style={styles.quiet} onClick={() => { reset(); onCancel(); }} disabled={sending}>
            Cancel
          </button>
        </div>
      )}

      {blob && status !== "recording" && (
        <>
          {previewUrl && <audio controls src={previewUrl} style={{ width: "100%" }} />}
          {withNote && (
            <input
              type="text"
              aria-label="Note to go with your answer (optional)"
              placeholder="Add a note (optional)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              disabled={sending}
              style={styles.input}
            />
          )}
          <div style={{ display: "flex", gap: 8 }}>
            <button style={styles.secondary} onClick={reset} disabled={sending}>
              Discard
            </button>
            <button style={styles.candle} onClick={() => void send()} disabled={sending}>
              {sending ? "Sending…" : sendLabel}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

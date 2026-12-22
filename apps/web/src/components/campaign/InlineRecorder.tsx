import { AnswerRecorder } from "@bardcast/app-kit";
import { on } from "@bardcast/brand";
import { styles } from "../../ui.js";

/** Answering in the middle of a campaign's page. */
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
  if (!submit) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <p style={{ ...styles.muted, margin: 0 }}>This is a sample campaign. Join or start your own to record an answer.</p>
        <button style={styles.secondary} onClick={onCancel}>
          Close
        </button>
      </div>
    );
  }
  return (
    <div style={{ borderTop: `1px solid ${on.line}`, paddingTop: 12 }}>
      <AnswerRecorder
        label={label}
        sendLabel={sendLabel}
        withNote={withNote}
        onCancel={onCancel}
        onSend={async ({ audio, text }) => {
          if (!audio) return;
          await submit(audio, text ?? "");
          onSent();
        }}
      />
    </div>
  );
}

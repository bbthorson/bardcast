import { useReportMicrophone } from "@bardcast/app-kit";
import { useAudioRecorder } from "@antiphony/capture-kit";
import { color } from "@bardcast/brand";
import type { SealImprint } from "@bardcast/domain";
import { useEffect, useMemo, useState } from "react";
import { imprintFrom, playerSeal, PRESS_MS, type MySeal } from "../seal.js";
import { SealMark, styles } from "../ui.js";

/** Say something, see the seal it makes, keep it or try again. The recording never leaves this component. */
export function PressSeal({ did, mine }: { did: string; mine: MySeal }) {
  const { status, start, stop, recording, reset, error, errorKind } = useAudioRecorder({ maxDurationMs: PRESS_MS });
  useReportMicrophone({ error, errorKind });
  const [pressed, setPressed] = useState<{ blob: Blob; imprint: SealImprint | null } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [kept, setKept] = useState(false);

  const blob = recording?.blob;
  useEffect(() => {
    if (!blob) return;
    let cancelled = false;
    imprintFrom(blob)
      .catch(() => null)
      .then((imprint) => {
        if (!cancelled) setPressed({ blob, imprint });
      });
    return () => {
      cancelled = true;
    };
  }, [blob]);

  const result = blob && pressed?.blob === blob ? pressed : null;
  const draft = result?.imprint ?? null;
  const shown = useMemo(() => playerSeal(did, draft ?? mine.imprint, { hue: 35, bars: 72, amp: 15 }), [did, draft, mine.imprint]);

  function record() {
    setKept(false);
    setSaveFailed(false);
    reset();
    void start();
  }

  async function keep() {
    if (!draft) return;
    setSaving(true);
    setSaveFailed(false);
    try {
      await mine.press(draft);
      reset();
      setKept(true);
    } catch {
      setSaveFailed(true);
    } finally {
      setSaving(false);
    }
  }

  const problem =
    status === "error" && error
      ? errorKind === "permission-denied"
        ? "Bardcast can't use your microphone. Allow it in your browser's settings, then try again."
        : "We couldn't record that. Try again."
      : result && !draft
        ? "We couldn't hear you in that one. Try again, a little closer."
        : saveFailed
          ? "We couldn't save your seal. Try again."
          : null;

  return (
    <div style={{ display: "flex", gap: 18, alignItems: "center", flexWrap: "wrap" }}>
      <SealMark seal={shown} size={112} label={draft ? "The seal you just made" : "Your seal"} />
      <div style={{ flex: "1 1 180px", display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 10 }}>
        <p role="status" style={{ ...styles.muted, margin: 0 }}>
          {status === "recording"
            ? "Say your name, a line, anything."
            : draft
              ? "This is what you sound like in wax. Keep it?"
              : kept
                ? "That's your seal now. Your party will see it too."
                : mine.imprint
                  ? "Pressed from your voice. Your party sees it next to your name."
                  : "Say something for a few seconds and its sound becomes your seal, the mark your party sees. The recording stays on this device."}
        </p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {status === "recording" ? (
            <button style={styles.compact} onClick={stop}>
              Stop
            </button>
          ) : draft ? (
            <>
              <button style={styles.compact} disabled={saving} onClick={() => void keep()}>
                {saving ? "Saving…" : "Keep this seal"}
              </button>
              <button style={styles.quiet} disabled={saving} onClick={record}>
                Try again
              </button>
              {mine.imprint && (
                <button style={styles.quiet} disabled={saving} onClick={reset}>
                  Keep my old one
                </button>
              )}
            </>
          ) : (
            <button style={styles.compact} onClick={record}>
              {mine.imprint ? "Press a new one" : "Press your seal"}
            </button>
          )}
        </div>
        {problem && (
          <p role="alert" style={{ color: color.hearthSoft, fontSize: 14, margin: 0 }}>
            {problem}
          </p>
        )}
      </div>
    </div>
  );
}

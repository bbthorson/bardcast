import { TrainVoiceResponse, VoiceResponse, type VoiceProfile } from "@bardcast/domain";
import { useCallback, useEffect, useState } from "react";
import { request } from "./request.js";

/**
 * Orchestrator-backed voice-clone lifecycle (docs/hosting.md, docs/character-creation.md).
 *
 * One voice profile per player (keyed by DID on the orchestrator). Consent is a
 * real, revocable gate: granting consent persists to D1, training an IVC sends
 * what the player has recorded (or arms auto-cloning on their next campaign
 * reply), linking a PVC imports a private ElevenLabs share link, and revoking
 * deletes the model at ElevenLabs.
 */

export function useVoiceClone(did: string, simulated: boolean) {
  const [attempt, setAttempt] = useState(0);
  const key = `${did}#${attempt}`;
  const [loadFailed, setLoadFailed] = useState(false);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const [profile, setProfile] = useState<VoiceProfile | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const loading = loadedKey !== key;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    request("/api/voice", VoiceResponse, { did })
      .then(({ profile }) => ({ profile, failed: false }))
      // A demo session has no orchestrator to ask: no voice, and no error.
      .catch(() => ({ profile: null, failed: !simulated }))
      .then((loaded) => {
        if (!cancelled) {
          setProfile(loaded.profile);
          setLoadFailed(loaded.failed);
          setError(null);
          setNotice(null);
          setLoadedKey(key);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [did, key, simulated]);

  /** Make one change: hold the buttons, say what went wrong. True if it worked. */
  const run = useCallback(async (change: () => Promise<{ profile: VoiceProfile | null }>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      setProfile((await change()).profile);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  /** Give consent and mark as unlinked (ready for IVC or PVC). */
  const startClone = useCallback(
    () => run(() => request("/api/voice/consent", VoiceResponse, { method: "POST", did, failed: "We couldn't save your permission. Try again." })),
    [did, run],
  );

  /** Train an Instant Voice Clone from what the player has recorded (or arm auto-clone). */
  const trainIvc = useCallback(
    () =>
      run(async () => {
        const res = await request("/api/voice/ivc", TrainVoiceResponse, { method: "POST", json: {}, did, failed: "We couldn't build your voice. Try again." });
        setNotice(
          !res.trained
            ? "No recordings yet. We'll build your voice from the next answer you record."
            : res.sampleCount > 0
              ? `Built your voice from ${res.sampleCount} ${res.sampleCount === 1 ? "recording" : "recordings"}.`
              : "Your voice is ready.",
        );
        return res;
      }),
    [did, run],
  );

  /** Link a user-owned ElevenLabs shared Professional Voice Clone link. */
  const linkPvc = useCallback(
    (sharingLink: string) =>
      run(() => request("/api/voice/pvc", VoiceResponse, { method: "POST", json: { sharingLink }, did, failed: "We couldn't link that ElevenLabs voice. Try again." })),
    [did, run],
  );

  /** No to a clone, before there is one: their character speaks in a stock voice. */
  const sayNo = useCallback(
    () => run(() => request("/api/voice", VoiceResponse, { method: "DELETE", did, failed: "We couldn't save that. Try again." })),
    [did, run],
  );

  /** Honour a consent revocation: delete the provider clone and unlink. */
  const revoke = useCallback(
    () => run(() => request("/api/voice", VoiceResponse, { method: "DELETE", did, failed: "We couldn't delete your voice. Try again." })),
    [did, run],
  );

  return { profile, loading, loadFailed, reload, busy, error, notice, startClone, trainIvc, linkPvc, sayNo, revoke };
}

const LABEL: Record<VoiceProfile["status"], string> = {
  unlinked: "not set up yet",
  ivc: "ready",
  pvc: "ready · professional clone",
};

/** How your voice stands, in a few words. */
export const voiceStanding = ({ profile, loadFailed }: Pick<ReturnType<typeof useVoiceClone>, "profile" | "loadFailed">) => (loadFailed ? "couldn't load" : LABEL[profile?.status ?? "unlinked"]);

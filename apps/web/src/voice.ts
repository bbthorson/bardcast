import type { VoiceProfile } from "@bardcast/domain";
import { useCallback, useEffect, useState } from "react";

/**
 * Orchestrator-backed voice-clone lifecycle (docs/hosting.md, docs/character-creation.md).
 *
 * One voice profile per player (keyed by DID on the orchestrator). Consent is a
 * real, revocable gate: granting consent persists to D1, training an IVC sends
 * the player's session-zero recordings (or arms auto-cloning on first campaign
 * reply), linking a PVC imports a private ElevenLabs share link, and revoking
 * deletes the model at ElevenLabs.
 */

const ORCHESTRATOR =
  (import.meta.env["VITE_ORCHESTRATOR_URL"] as string | undefined) ??
  (import.meta.env.DEV ? "http://127.0.0.1:8787" : "");

function headersFor(did: string, json = false): Record<string, string> {
  const headers: Record<string, string> = {};
  if (json) headers["content-type"] = "application/json";
  if (did) headers["X-Acting-Did"] = did;
  return headers;
}

async function readError(res: Response, fallback: string): Promise<string> {
  const body = ((await res.json().catch(() => ({}))) as { message?: string; error?: string }) || {};
  return body.message || body.error || fallback;
}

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
    fetch(`${ORCHESTRATOR}/api/voice`, {
      headers: headersFor(did),
      credentials: "include",
    })
      .then(async (res) => {
        if (!res.ok) throw new Error("voice profile didn't load");
        const data = (await res.json()) as { profile: VoiceProfile | null };
        return { profile: data.profile ?? null, failed: false };
      })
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

  /** Give consent and mark as unlinked (ready for IVC or PVC). */
  const startClone = useCallback(async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`${ORCHESTRATOR}/api/voice/consent`, {
        method: "POST",
        headers: headersFor(did),
        credentials: "include",
      });
      if (!res.ok) throw new Error(await readError(res, "Could not save voice consent."));
      const data = (await res.json()) as { profile: VoiceProfile };
      setProfile(data.profile);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save voice consent.");
    } finally {
      setBusy(false);
    }
  }, [did]);

  /** Train an Instant Voice Clone from the player's session-zero recordings (or arm auto-clone). */
  const trainIvc = useCallback(async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`${ORCHESTRATOR}/api/voice/ivc`, {
        method: "POST",
        headers: headersFor(did, true),
        credentials: "include",
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error(await readError(res, "Could not build voice clone."));
      const data = (await res.json()) as { profile: VoiceProfile; trained: boolean; sampleCount: number };
      setProfile(data.profile);
      if (data.trained) {
        setNotice(
          data.sampleCount > 0
            ? `Built your voice from ${data.sampleCount} ${data.sampleCount === 1 ? "recording" : "recordings"}.`
            : "Your voice is ready.",
        );
      } else {
        setNotice(
          "No recordings yet. We'll build your voice from your first recorded answer.",
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not build voice clone.");
    } finally {
      setBusy(false);
    }
  }, [did]);

  /** Link a user-owned ElevenLabs shared Professional Voice Clone link. */
  const linkPvc = useCallback(
    async (sharingLink: string) => {
      setBusy(true);
      setError(null);
      setNotice(null);
      try {
        const res = await fetch(`${ORCHESTRATOR}/api/voice/pvc`, {
          method: "POST",
          headers: headersFor(did, true),
          credentials: "include",
          body: JSON.stringify({ sharingLink }),
        });
        if (!res.ok) throw new Error(await readError(res, "Could not link ElevenLabs voice."));
        const data = (await res.json()) as { profile: VoiceProfile };
        setProfile(data.profile);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not link ElevenLabs voice.");
      } finally {
        setBusy(false);
      }
    },
    [did],
  );

  /** Honour a consent revocation: delete the provider clone and unlink. */
  const revoke = useCallback(async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`${ORCHESTRATOR}/api/voice`, {
        method: "DELETE",
        headers: headersFor(did),
        credentials: "include",
      });
      if (!res.ok) throw new Error(await readError(res, "Could not revoke voice clone."));
      const data = (await res.json()) as { profile: VoiceProfile };
      setProfile(data.profile);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not revoke voice clone.");
    } finally {
      setBusy(false);
    }
  }, [did]);

  return { profile, loading, loadFailed, reload, busy, error, notice, startClone, trainIvc, linkPvc, revoke };
}

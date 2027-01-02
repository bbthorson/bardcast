import { seal } from "@bardcast/brand";
import { imprintOf, type SealImprint } from "@bardcast/domain";
import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchSealApi, pressSealApi } from "./api.js";

/** A few seconds of talking fills a seal. A whole answer would blur into an even ring. */
export const PRESS_MS = 6_000;

/** Press the start of a recording into an imprint, here on the device. Null if there's no voice in it. */
export async function imprintFrom(audio: Blob): Promise<SealImprint | null> {
  // Only decodes, so it needs no tap to start and plays nothing.
  const decoder = new OfflineAudioContext(1, 1, 22_050);
  const decoded = await decoder.decodeAudioData(await audio.arrayBuffer());
  return imprintOf(decoded.getChannelData(0).subarray(0, Math.ceil((decoded.sampleRate * PRESS_MS) / 1000)));
}

export interface MySeal {
  /** Undefined until we know. Null when they haven't pressed one. */
  imprint: SealImprint | null | undefined;
  press: (imprint: SealImprint) => Promise<void>;
}

/** The signed-in player's seal, shared by every screen that shows it. */
export function useMySeal(did: string, simulated: boolean): MySeal {
  const [loaded, setLoaded] = useState<{ did: string; imprint: SealImprint | null } | null>(null);
  useEffect(() => {
    if (simulated) return;
    let cancelled = false;
    // If it doesn't load, the stand-in stays up and nothing gets pressed over what might be there.
    fetchSealApi().then(
      (imprint) => {
        if (!cancelled) setLoaded({ did, imprint });
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [did, simulated]);

  const press = useCallback(
    async (imprint: SealImprint) => {
      await pressSealApi(imprint);
      setLoaded({ did, imprint });
    },
    [did],
  );

  const imprint = loaded?.did === did ? loaded.imprint : undefined;
  return useMemo(() => ({ imprint, press }), [imprint, press]);
}

/** A player's seal: the wax is theirs by DID, the imprint by voice once they've pressed one. */
export function playerSeal(did: string, imprint: SealImprint | null | undefined, options: { hue?: number; bars?: number; bone?: boolean; amp?: number } = {}) {
  return seal(did, { ...options, ...(imprint ? { envelope: imprint } : {}) });
}

/** Wax that's nobody's yet: they haven't signed in, or haven't said who they are. It takes their colour when they do. */
export const unpressed = seal("you", { bone: true, envelope: [] });

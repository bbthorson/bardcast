import type { AccountCopy, CreationView, OwnCharacter, RpgActorLookup, SrdClass } from "@bardcast/domain";
import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchMyCharacters, fetchMyRpgActor, importRpgActorApi, putInAccount, syncToRpgActorApi } from "./api.js";
import { creations } from "./creations.js";

const said = (err: unknown) => (err instanceof Error ? err.message : String(err));

export interface MyCharacters {
  /** Made in session zero and being made, newest first. Null while loading. */
  made: CreationView[] | null;
  /** Saved characters that didn't come from session zero. */
  imported: OwnCharacter[];
  /** Where each saved character stands with their own account, by character id. */
  account: ReadonlyMap<string, AccountCopy | undefined>;
  /** They said yes to one being public there. Rejects with why it couldn't be. */
  agree: (characterId: string) => Promise<void>;
  failed: boolean;
  retry: () => void;
  /** Their public rpg.actor presence, if any. */
  rpgActor: RpgActorLookup | null;
  importing: { busy: boolean; error: string | null; run: (params: { displayName: string; class?: SrdClass }) => Promise<void> };
  syncing: { busy: string | null; done: string | null; error: string | null; run: (characterId: string) => Promise<void> };
}

/** The signed-in player's characters, and what they can do with them on rpg.actor. */
export function useMyCharacters(did: string, simulated: boolean): MyCharacters {
  const [made, setMade] = useState<CreationView[] | null>(null);
  const [owned, setOwned] = useState<OwnCharacter[]>([]);
  const [rpgActor, setRpgActor] = useState<RpgActorLookup | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([creations.list(did), fetchMyCharacters(did)]).then(
      ([nextMade, nextOwned]) => {
        if (cancelled) return;
        setMade(nextMade);
        setOwned(nextOwned);
        setFailed(false);
      },
      () => {
        if (cancelled) return;
        // Keep whatever was loaded before; a demo session has nothing to load.
        if (simulated) setMade([]);
        else setFailed(true);
      },
    );
    fetchMyRpgActor(did).then(
      (found) => !cancelled && setRpgActor(found),
      () => !cancelled && setRpgActor(null),
    );
    return () => {
      cancelled = true;
    };
  }, [did, simulated, attempt]);

  const imported = useMemo(() => {
    const fromSessionZero = new Set((made ?? []).map((c) => c.creation.character).filter(Boolean));
    return owned.filter((c) => !fromSessionZero.has(c.id));
  }, [made, owned]);

  const account = useMemo(() => new Map(owned.map((c) => [c.id, c.account])), [owned]);
  const agree = useCallback(
    async (characterId: string) => {
      const now = await putInAccount(characterId, did);
      setOwned((all) => all.map((c) => (c.id === characterId ? { ...c, account: now } : c)));
    },
    [did],
  );

  const [importState, setImportState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const runImport = useCallback(
    async (params: { displayName: string; class?: SrdClass }) => {
      setImportState({ busy: true, error: null });
      try {
        await importRpgActorApi(params, did);
        retry();
        setImportState({ busy: false, error: null });
      } catch (err) {
        setImportState({ busy: false, error: simulated ? "Importing from rpg.actor needs the real table, not the demo." : said(err) });
      }
    },
    [did, simulated, retry],
  );

  const [syncState, setSyncState] = useState<{ busy: string | null; done: string | null; error: string | null }>({ busy: null, done: null, error: null });
  const runSync = useCallback(
    async (characterId: string) => {
      setSyncState((s) => ({ ...s, busy: characterId, error: null }));
      try {
        await syncToRpgActorApi(characterId, did);
        setSyncState({ busy: null, done: characterId, error: null });
        fetchMyRpgActor(did).then(setRpgActor, () => undefined);
      } catch (err) {
        setSyncState((s) => ({ ...s, busy: null, error: simulated ? "Syncing to rpg.actor needs a real AT Protocol sign-in." : said(err) }));
      }
    },
    [did, simulated],
  );

  return { made, imported, account, agree, failed, retry, rpgActor, importing: { ...importState, run: runImport }, syncing: { ...syncState, run: runSync } };
}

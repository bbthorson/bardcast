import { Button, Dialog, Notice } from "@bardcast/app-kit";
import type { OwnCharacter } from "@bardcast/domain";
import { useEffect, useState } from "react";
import { fetchMyCharacters, joinFromGroupApi, type Joined } from "../api.js";
import { path } from "../routes.js";
import { WhoToBring } from "./WhoToBring.js";

/** Who they're bringing to a campaign, or onto their group's road. To begin with it's who they came to the group as. */
export function JoinDialog({ did, campaignId, title, about, cameAs, onClose, onJoined }: { did: string; campaignId: string; title: string; /** Who'll hear them there. */ about: string; cameAs?: string | undefined; onClose: () => void; onJoined: (to: Joined) => void }) {
  const [mine, setMine] = useState<OwnCharacter[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetchMyCharacters(did).then(
      (found) => {
        if (!cancelled) setMine(found);
      },
      (err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [did]);
  const chosen = mine?.find((c) => c.id === (picked ?? cameAs)) ?? mine?.[0];

  const join = async () => {
    if (!chosen) return;
    setBusy(true);
    setError(null);
    try {
      onJoined(await joinFromGroupApi(campaignId, chosen.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <Dialog label={title} className="w-dialog" onClose={onClose}>
      <div className="sheet">
        <h2 className="type-h2">{title}</h2>
        <p className="type-muted">{about}</p>
        {mine === null && !error && <p className="type-small">Finding your characters…</p>}
        {mine && mine.length > 0 && <WhoToBring mine={mine} chosen={chosen?.id ?? null} onChoose={setPicked} />}
        {mine?.length === 0 && <p>You need a character first. Make one, then come back here.</p>}
        {error && <Notice tone="bad">{error}</Notice>}
        <div className="flex flex-wrap gap-3">
          {mine?.length === 0 ? (
            <Button href={path.characters}>Make a character</Button>
          ) : (
            <Button disabled={!chosen || busy} onClick={() => void join()}>
              {busy ? "Joining…" : chosen ? `Join as ${chosen.profile.displayName}` : "Join"}
            </Button>
          )}
          <Button look="quiet" disabled={busy} onClick={onClose}>
            Not now
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

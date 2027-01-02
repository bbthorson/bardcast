import { Button, Field, Notice, Page, Sheet } from "@bardcast/app-kit";
import type { OwnCharacter } from "@bardcast/domain";
import { useEffect, useState, type FormEvent } from "react";
import { fetchMyCharacters, startGroupApi, type Joined } from "../api.js";
import { WhoToBring } from "../components/WhoToBring.js";
import { path } from "../routes.js";

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** A group of friends with no campaign yet. They talk on its road (docs/play.md) until there is one. */
export function StartGroup({ did, onBack, onStarted }: { did: string; onBack: () => void; onStarted: (to: Joined) => void }) {
  const [mine, setMine] = useState<OwnCharacter[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetchMyCharacters(did).then(
      (found) => {
        if (!cancelled) setMine(found);
      },
      (err) => {
        if (!cancelled) setError(messageOf(err));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [did]);
  const chosen = mine?.find((c) => c.id === picked) ?? mine?.[0];

  const start = async (e: FormEvent) => {
    e.preventDefault();
    if (!chosen || !name.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      onStarted(await startGroupApi(name.trim(), chosen.id));
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  };

  return (
    <Page back={onBack} title="Start a group" lede="Your characters can talk to each other on the road, whenever anyone has something to say. Nobody has to run a campaign.">
      {mine === null && !error && <p className="type-muted">Finding your characters…</p>}
      {mine?.length === 0 && (
        <div className="flex flex-col gap-3">
          <p>You need a character first. Make one, then come back here.</p>
          <Button look="next" className="self-start" href={path.characters}>
            Make a character
          </Button>
        </div>
      )}
      {mine && mine.length > 0 && (
        <form className="flex flex-col gap-5" onSubmit={(e) => void start(e)}>
          <Sheet>
            <Field label="What's the group called?">{(control) => <input {...control} className="field" maxLength={200} placeholder="The Tuesday lot" value={name} onChange={(e) => setName(e.target.value)} disabled={busy} />}</Field>
          </Sheet>
          <WhoToBring mine={mine} chosen={chosen?.id ?? null} onChoose={setPicked} />
          {error && <Notice tone="bad">{error}</Notice>}
          <Button type="submit" look="next" className="self-start" disabled={busy || !name.trim()}>
            {busy ? "Starting…" : `Start as ${chosen!.profile.displayName}`}
          </Button>
        </form>
      )}
      {mine === null && error && <Notice tone="bad">{error}</Notice>}
    </Page>
  );
}

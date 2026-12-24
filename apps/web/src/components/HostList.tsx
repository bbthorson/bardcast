import { Button, Field, Notice } from "@bardcast/app-kit";
import type { Host } from "@bardcast/domain";
import { useEffect, useState, type FormEvent } from "react";
import { addHostApi, fetchHosts, removeHostApi } from "../api.js";

const said = (err: unknown) => (err instanceof Error ? err.message : "That didn't work. Try again.");

/** Who may host campaigns, for whoever runs Bardcast to say. */
export function HostList() {
  const [hosts, setHosts] = useState<Host[] | null>(null);
  const [handle, setHandle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchHosts().then(
      (next) => !cancelled && setHosts(next),
      (err: unknown) => !cancelled && setError(said(err)),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  async function change(work: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(said(err));
    }
    setBusy(false);
  }

  function add(e: FormEvent) {
    e.preventDefault();
    void change(async () => {
      const host = await addHostApi(handle.trim());
      setHosts((prev) => [...(prev ?? []).filter((h) => h.did !== host.did), host]);
      setHandle("");
    });
  }

  return (
    <div className="flex flex-col gap-3.5">
      <p className="type-muted">You can always host. So can anyone here. Take someone off and they keep their campaigns, but can't make new ones or new chapters.</p>
      {hosts?.length === 0 && <p className="type-muted">Nobody else yet.</p>}
      {hosts && hosts.length > 0 && (
        <ul className="flex list-none flex-col gap-2">
          {hosts.map((h) => (
            <li key={h.did} className="flex items-center justify-between gap-3">
              <span className="min-w-0 font-semibold wrap-anywhere">@{h.handle}</span>
              <Button
                disabled={busy}
                aria-label={`Take @${h.handle} off the list`}
                onClick={() =>
                  void change(async () => {
                    await removeHostApi(h.did);
                    setHosts((prev) => prev?.filter((x) => x.did !== h.did) ?? null);
                  })
                }
              >
                Take off
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="flex flex-col items-start gap-3">
        <Field label="Their handle" className="w-full">
          {(control) => (
            <input {...control} className="field" placeholder="wren.bsky.social" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={handle} onChange={(e) => setHandle(e.target.value)} disabled={busy} />
          )}
        </Field>
        {error && <Notice tone="bad">{error}</Notice>}
        <Button type="submit" disabled={busy || !handle.trim()}>
          Let them host
        </Button>
      </form>
    </div>
  );
}

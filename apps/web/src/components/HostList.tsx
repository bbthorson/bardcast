import { Button, Field, Notice } from "@bardcast/app-kit";
import type { Host } from "@bardcast/domain";
import { useEffect, useState, type FormEvent } from "react";
import { addHostApi, fetchHosts, removeHostApi } from "../api.js";
import { styles } from "../ui.js";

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
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <p style={styles.muted}>You can always host. So can anyone here. Take someone off and they keep their campaigns, but can't make new ones or new chapters.</p>
      {hosts?.length === 0 && <p style={styles.muted}>Nobody else yet.</p>}
      {hosts && hosts.length > 0 && (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
          {hosts.map((h) => (
            <li key={h.did} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <span style={{ minWidth: 0, overflowWrap: "anywhere", fontWeight: 600 }}>@{h.handle}</span>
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
      <form onSubmit={add} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
        <Field label="Their handle" style={{ width: "100%" }}>
          {(control) => (
            <input {...control} style={styles.input} placeholder="wren.bsky.social" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={handle} onChange={(e) => setHandle(e.target.value)} disabled={busy} />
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

import { Button, Notice } from "@bardcast/app-kit";
import { on } from "@bardcast/brand";
import { FAILURE_KINDS, type Failure, type FailureKind } from "@bardcast/domain";
import { useEffect, useState } from "react";
import { clearFailureApi, fetchFailures } from "../api.js";
import { styles } from "../ui.js";

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** What has gone wrong lately, for whoever runs Bardcast. */
export function FailureList() {
  const [failures, setFailures] = useState<Failure[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchFailures().then(
      (next) => !cancelled && setFailures(next),
      (err: Error) => !cancelled && setError(err.message),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  async function clear(kind: FailureKind) {
    setError(null);
    try {
      await clearFailureApi(kind);
      setFailures((prev) => prev?.filter((f) => f.kind !== kind) ?? null);
    } catch {
      setError("We couldn't clear that. Try again.");
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {error ? (
        <Notice tone="bad">{error}</Notice>
      ) : (
        !failures?.length && <p style={styles.muted}>{failures ? "Nothing has gone wrong since you last cleared this." : "Loading…"}</p>
      )}
      {failures?.map((f) => (
        <div key={f.kind} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 6 }}>
          <p style={{ margin: 0, fontWeight: 600 }}>
            {FAILURE_KINDS[f.kind].label}
            {f.count > 1 && ` (${f.count})`}
          </p>
          <p style={{ ...styles.muted, fontSize: 14 }}>Last on {when(f.lastAt)}</p>
          <p style={{ ...styles.muted, fontSize: 14, overflowWrap: "anywhere" }}>{f.detail}</p>
          <details style={{ fontSize: 13, color: on.dim, maxWidth: "100%" }}>
            <summary style={{ cursor: "pointer" }}>What it happened to</summary>
            <ul style={{ listStyle: "disc", margin: "6px 0 0", paddingLeft: 18, overflowWrap: "anywhere" }}>
              {f.refs.map((ref) => (
                <li key={ref}>{ref}</li>
              ))}
            </ul>
          </details>
          <Button aria-label={`Clear: ${FAILURE_KINDS[f.kind].label}`} onClick={() => void clear(f.kind)}>
            Clear
          </Button>
        </div>
      ))}
    </div>
  );
}

import { Button, Notice } from "@bardcast/app-kit";
import { FAILURE_KINDS, type Failure, type FailureKind } from "@bardcast/domain";
import { useEffect, useState } from "react";
import { clearFailureApi, fetchFailures } from "../api.js";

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
    <div className="flex flex-col gap-4.5">
      {error ? (
        <Notice tone="bad">{error}</Notice>
      ) : (
        !failures?.length && <p className="type-muted">{failures ? "Nothing has gone wrong since you last cleared this." : "Loading…"}</p>
      )}
      {failures?.map((f) => (
        <div key={f.kind} className="flex flex-col items-start gap-1.5">
          <p className="font-semibold">
            {FAILURE_KINDS[f.kind].label}
            {f.count > 1 && ` (${f.count})`}
          </p>
          <p className="type-muted text-label">Last on {when(f.lastAt)}</p>
          <p className="type-muted text-label wrap-anywhere">{f.detail}</p>
          <details className="max-w-full text-note text-on-dim">
            <summary className="cursor-pointer">What it happened to</summary>
            <ul className="mt-1.5 list-disc pl-4.5 wrap-anywhere">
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

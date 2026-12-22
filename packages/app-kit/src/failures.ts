import { MAX_FAILURE_DETAIL, type AppFailureReport } from "@bardcast/domain";
import { useEffect } from "react";
import { ORCHESTRATOR } from "./orchestrator.js";

/** Told once each per visit: a crash in a loop is still one crash. */
const told = new Set<string>();

/** Tell whoever runs Bardcast that something broke here. Only for people who are signed in, and best effort. */
export function reportAppFailure(kind: AppFailureReport["kind"], err: unknown): void {
  const detail = (err instanceof Error ? `${err.name}: ${err.message}` : String(err)).slice(0, MAX_FAILURE_DETAIL) || "Unknown";
  if (told.has(kind + detail)) return;
  told.add(kind + detail);
  void fetch(`${ORCHESTRATOR}/api/failures`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    credentials: "include",
    keepalive: true,
    body: JSON.stringify({ kind, detail }),
  }).catch(() => undefined);
}

/** Report a recorder that failed. Saying no to the microphone isn't a failure. */
export function useReportMicrophone({ error, errorKind }: { error: string | null; errorKind: string | null }): void {
  useEffect(() => {
    if (error && errorKind !== "permission-denied") reportAppFailure("microphone", `${errorKind ?? "unknown"}: ${error}`);
  }, [error, errorKind]);
}

/** Errors no component caught. Ours only: extensions and other sites' scripts throw in the page too. */
export function watchForCrashes(): void {
  window.addEventListener("error", (e) => {
    if (e.error instanceof Error && e.filename.startsWith(window.location.origin)) reportAppFailure("app", e.error);
  });
  window.addEventListener("unhandledrejection", (e) => {
    if (e.reason instanceof Error && e.reason.stack?.includes(window.location.origin)) reportAppFailure("app", e.reason);
  });
}

import { FAILURE_KINDS, MAX_FAILURE_DETAIL, type Failure, type FailureKind } from "@bardcast/domain";
import type { CoreServices } from "../ports/index.js";

/** At most one alert per kind in this long: an outage is one thing to know about, not fifty. */
const ALERT_EVERY_MS = 60 * 60 * 1000;
/** The same thing failing again (the apps check every few seconds) is only noted this often. */
const REPEAT_EVERY_MS = 10 * 60 * 1000;
const MAX_REFS = 20;
/** Far longer than a chapter takes to write or voice. */
const STUCK_AFTER_MS = 30 * 60 * 1000;

/** Errors already reported close to where they happened, so whoever catches them next doesn't report them again. */
const reported = new WeakSet<object>();

/**
 * Something failed that a person will notice: log it, keep it for whoever runs
 * Bardcast, and alert them. Never throws, so it can't make things worse.
 *
 * `ref` names what it happened to. Neither it nor the error may hold a player's
 * own words: whoever runs Bardcast may be playing too.
 */
export async function reportFailure(svc: CoreServices, kind: FailureKind, ref: string, err: unknown): Promise<void> {
  if (typeof err === "object" && err !== null) {
    if (reported.has(err)) return;
    reported.add(err);
  }
  console.error(`[failure] ${kind} ${ref}:`, err);
  try {
    const now = svc.clock();
    const at = now.toISOString();
    const since = (iso: string | undefined) => (iso ? now.getTime() - Date.parse(iso) : Infinity);
    const known = (await svc.store.listFailures()).find((f) => f.kind === kind);
    const again = known?.refs.includes(ref) ?? false;
    if (known && again && since(known.lastAt) < REPEAT_EVERY_MS) return;

    const operators = svc.operators ?? [];
    const alert = !again && operators.length > 0 && since(known?.alertedAt) >= ALERT_EVERY_MS;
    const alertedAt = alert ? at : known?.alertedAt;
    const failure: Failure = {
      kind,
      count: (known?.count ?? 0) + (again ? 0 : 1),
      refs: [ref, ...(known?.refs ?? []).filter((r) => r !== ref)].slice(0, MAX_REFS),
      detail: (err instanceof Error ? err.message : String(err)).slice(0, MAX_FAILURE_DETAIL),
      firstAt: known?.firstAt ?? at,
      lastAt: at,
      ...(alertedAt ? { alertedAt } : {}),
    };
    await svc.store.putFailure(failure);
    if (alert) {
      await svc.engagement.notify({ about: "failure", ref: `failure.${kind}`, campaignTitle: "Bardcast", title: FAILURE_KINDS[kind].label, url: "/you", audience: operators });
    }
  } catch (inner) {
    console.error(`[failure] couldn't record ${kind}:`, inner);
  }
}

/**
 * A chapter whose server stopped halfway would say it's being worked on for
 * ever, and refuse to be tried again. Put it back where the DM can act on it.
 * Runs on a schedule (worker.ts).
 */
export async function freeStuckChapters(svc: CoreServices): Promise<number> {
  const now = svc.clock().getTime();
  let freed = 0;
  for (const { id, chapter } of await svc.store.listWorkingChapters()) {
    if (now - Date.parse(chapter.workStartedAt ?? chapter.createdAt) < STUCK_AFTER_MS) continue;
    const voicing = chapter.status === "rendering";
    await svc.store.putChapter(id, { ...chapter, status: voicing ? "script_ready" : "failed" });
    await reportFailure(svc, voicing ? "voicing" : "chapter", id, new Error("It stopped partway and never finished."));
    freed++;
  }
  return freed;
}

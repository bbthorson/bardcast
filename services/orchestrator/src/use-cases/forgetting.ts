import type { ToForget } from "@bardcast/domain";
import type { CoreServices } from "../ports/index.js";
import { reportFailure } from "./failures.js";

/**
 * Antiphony takes about twenty deletes a minute from all of Bardcast, and
 * someone leaving a long campaign can have more than that. So what it still has to
 * delete is written down first, and worked through until it's done, whether
 * Antiphony was busy or away.
 */
const AT_ONCE = 12;

/** Have Antiphony delete these: as many as it will take now, and the rest on the schedule (worker.ts). */
export async function forgetRecordings(svc: CoreServices, recordings: ToForget[]): Promise<void> {
  if (recordings.length === 0) return;
  const addedAt = svc.clock().toISOString();
  await Promise.all(recordings.map((r) => svc.store.putToForget(r, addedAt)));
  await forgetWaiting(svc);
}

/** The next few. Runs every 15 minutes (worker.ts). */
export async function forgetWaiting(svc: CoreServices): Promise<void> {
  for (const recording of await svc.store.listToForget(AT_ONCE)) {
    const { uri, onlyCopy } = recording;
    try {
      if (onlyCopy) await svc.antiphony.deleteReply(uri);
      else await svc.ownSpace?.antiphony.forget(uri);
      await svc.store.deleteToForget(uri);
    } catch (err) {
      // To the back, so one that can't be deleted doesn't hold up the others.
      await svc.store.putToForget(recording, svc.clock().toISOString());
      await reportFailure(svc, "recording", uri, err);
    }
  }
}

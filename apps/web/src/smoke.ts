import { useSyncExternalStore } from "react";

/**
 * The smoke you sign in through. Signing in leaves for the player's own
 * provider and comes back as a fresh page load, so it can't be one shot: the
 * smoke closes over before we go, and the page that comes back starts inside it
 * and clears. A note in this tab's sessionStorage joins the two halves.
 *
 * The orchestrator has already said yes by the time the smoke rises, so a
 * mistyped handle never sees it.
 */
export type Smoke = "clear" | "rising" | "full" | "clearing";

const KEY = "bardcast.web.through-smoke";
/** Match the animations in index.css. */
const RISE_MS = 1300;
const CLEAR_MS = 1100;
const STILL_MS = 400;
/** A note older than this is from a sign-in that was given up on. */
const STALE_MS = 15 * 60 * 1000;
/** Whatever is still loading, nobody waits in the smoke longer than this. */
export const LONGEST_WAIT_MS = 4000;

const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function takeNote(): boolean {
  try {
    const left = Number(sessionStorage.getItem(KEY));
    sessionStorage.removeItem(KEY);
    return left > 0 && Date.now() - left < STALE_MS;
  } catch {
    return false;
  }
}

/** This page load is someone coming back from their provider. Read once: it says so only once. */
export const cameThroughSmoke = takeNote();

let now: Smoke = cameThroughSmoke ? "full" : "clear";
let timer: number | undefined;
const listeners = new Set<() => void>();

function set(next: Smoke, then?: { after: number; run: () => void }) {
  window.clearTimeout(timer);
  now = next;
  if (then) timer = window.setTimeout(then.run, still() ? STILL_MS : then.after);
  listeners.forEach((l) => l());
}

/** Fill the screen, then go to the provider's page. */
export function leaveThroughSmoke(url: string): void {
  set("rising", {
    after: RISE_MS,
    run: () => {
      try {
        sessionStorage.setItem(KEY, String(Date.now()));
      } catch {
        /* private mode: they come back to a plain page */
      }
      window.location.assign(url);
    },
  });
}

/** Whatever is underneath is ready to be seen. */
export function clearSmoke(): void {
  if (now === "full") set("clearing", { after: CLEAR_MS, run: () => set("clear") });
}

// Back from the provider's page, the browser may show this one just as it was left: full of smoke.
window.addEventListener("pageshow", (e) => {
  if (e.persisted) {
    takeNote();
    set("clear");
  }
});

export function useSmoke(): Smoke {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => now,
  );
}

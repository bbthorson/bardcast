import { ORCHESTRATOR } from "@bardcast/app-kit";
import type { Player } from "@bardcast/domain";
import {
  AuthError,
  createAuthClient,
  createRecentAccounts,
  takeAuthError,
  type User,
} from "@phonicfactory/atproto-cf-auth/client";
import { useCallback, useEffect, useState } from "react";
import { leaveThroughSmoke } from "./smoke.js";

/**
 * The web front door's view of AT-Proto sign-in.
 *
 * Sign-in runs on the orchestrator (`AtprotoIdentityProvider`, mounted at
 * `/atproto`) using `@phonicfactory/atproto-cf-auth`; this hook is the browser half,
 * on the same package's headless client:
 *
 *  - `signIn(handle)` cleans up the handle, POSTs to `/atproto/login` and sends
 *    the browser to the player's PDS. After consent `/atproto/callback` sets an
 *    httpOnly session cookie and redirects back here.
 *  - `signUp()` is for someone without an account: the host's sign-up page
 *    (bsky.social by default) opens, and they come back signed in through the
 *    same callback. A sign-up gets the base scopes only, not the space scopes,
 *    which are asked of an existing PDS.
 *  - On load we ask `/atproto/session` who we are (the cookie is httpOnly, so
 *    JS can't read the DID directly). A real session is remembered on this
 *    device (`recentAccounts`), so the next sign-in is one tap.
 *
 * Dev fallback: when no orchestrator is reachable (running this app on its own),
 * sign-in drops into a *simulated* session so the whole front door is walkable
 * without a backend. Simulated sessions are marked and never touch the network.
 * TODO(bardcast): remove the fallback once the orchestrator is a hard dependency.
 */

const SIM_KEY = "bardcast.web.simulated-session";

export interface SessionState {
  player: Player | null;
  /** True only during the one-time session resolution on mount (drives the full-page splash). */
  initializing: boolean;
  /** True when the current session is the offline dev stub, not a real PDS login. */
  simulated: boolean;
  /** A sign-in that failed at the PDS, read once from `?auth_error=` on load. */
  error: AuthError | null;
}

function loadSimulated(): Player | null {
  try {
    const raw = localStorage.getItem(SIM_KEY);
    return raw ? (JSON.parse(raw) as Player) : null;
  } catch {
    return null;
  }
}

/** Build a stand-in Player from a handle for the offline dev path. */
function simulatedPlayer(handle: string): Player {
  const clean = handle.trim().replace(/^@/, "");
  return {
    // A did:web derived from the handle — clearly a stand-in, not a resolved DID.
    did: `did:web:${clean || "guest.bardcast.local"}`,
    handle: clean || undefined,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Where to land after signing in: the page the player was on, so an invite link
 * (`/join?code=…`) survives the round trip to their PDS. The public pages go home,
 * where `useArrival` takes over. `goal` is somewhere they asked for by name.
 */
function returnTo(goal?: string): { returnTo?: string } {
  if (goal) return { returnTo: goal };
  const { pathname, search } = window.location;
  return pathname === "/" || pathname === "/your-data" ? {} : { returnTo: pathname + search };
}

/** Bardcast's sign-in routes, via the shared package's browser client. */
export const auth = createAuthClient({
  basePath: `${ORCHESTRATOR}/atproto`,
  // Cross-origin in `vite dev` (web and orchestrator on different ports).
  fetch: (input, init) => fetch(input, { ...init, credentials: "include" }),
  navigate: leaveThroughSmoke,
});

/**
 * Accounts this browser has signed in with, for "Continue as" cards in the
 * sign-in dialog. On this device only (localStorage), no tokens: DID, handle,
 * display name and avatar URL. Remembering one looks its profile up on
 * Bluesky's public API, sending only the DID. Signing out keeps it; the ✕ on
 * its card forgets it.
 */
export const recentAccounts = createRecentAccounts();

function toPlayer(user: User): Player {
  return { did: user.did, createdAt: user.signedInAt, ...(user.handle ? { handle: user.handle } : {}) };
}

/**
 * A sign-in that failed at the PDS comes back as `?auth_error=`. Read once, when
 * the module loads: `takeAuthError` also removes it from the URL, so reading it
 * in an effect loses it to StrictMode's second run.
 */
const redirectError = takeAuthError();

export function useSession() {
  const [state, setState] = useState<SessionState>({
    player: null,
    initializing: true,
    simulated: false,
    error: null,
  });

  // On load: prefer a real orchestrator session; fall back to a simulated one
  // left in localStorage from a previous offline sign-in.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const sim = loadSimulated();
      try {
        const user = await auth.getUser();
        if (cancelled) return;
        if (user) {
          setState({ player: toPlayer(user), initializing: false, simulated: false, error: null });
          // Best-effort: a missing profile only means no card next time.
          void recentAccounts.remember(user).catch(() => undefined);
          return;
        }
      } catch {
        // Orchestrator unreachable — stay on whatever simulated session we have.
      }
      if (cancelled) return;
      setState({ player: sim, initializing: false, simulated: sim !== null, error: redirectError });
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /**
   * Start a sign-in for a normalised handle or DID (the sign-in dialog's
   * controller normalises and checks it first). Navigates to the player's PDS,
   * or throws an `AuthError` for the dialog to show. Says whether this ended in
   * a simulated session, which never leaves the page.
   */
  const signIn = useCallback(async (handle: string, goal?: string): Promise<"leaving" | "simulated"> => {
    try {
      // Navigates to the player's PDS on success; we come back via /atproto/callback.
      await auth.signIn(handle, returnTo(goal));
      return "leaving";
    } catch (err) {
      // Only a genuinely unreachable orchestrator drops us into the simulated
      // dev session. Anything else (a typo'd handle, a PDS that won't answer)
      // is a real error the player must see.
      if (err instanceof AuthError && err.code === "network_error") {
        const player = simulatedPlayer(handle);
        try {
          localStorage.setItem(SIM_KEY, JSON.stringify(player));
        } catch {
          /* private mode — session lives only in memory this tab */
        }
        setState({ player, initializing: false, simulated: true, error: null });
        return "simulated";
      }
      throw err;
    }
  }, []);

  /** Create an account at the default host, then come back signed in. Throws an `AuthError`. */
  const signUp = useCallback(async (goal?: string) => {
    await auth.signUp(returnTo(goal));
  }, []);

  const signOut = useCallback(async () => {
    try {
      localStorage.removeItem(SIM_KEY);
    } catch {
      /* ignore */
    }
    // Best-effort: clear the real cookie too if an orchestrator is there.
    await auth.signOut().catch(() => undefined);
    setState({ player: null, initializing: false, simulated: false, error: null });
  }, []);

  return { ...state, signIn, signUp, signOut };
}

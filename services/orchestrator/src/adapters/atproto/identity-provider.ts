import type { Player } from "@bardcast/domain";
import {
  createAtprotoAuth,
  isValidHandle,
  normalizeHandle,
  type AtprotoAuth,
  type AtprotoAuthOptions,
  type AuthStore,
} from "@phonicfactory/atproto-cf-auth/server";
import { Hono } from "hono";
import type { IdentityProvider } from "../../ports/identity-provider.js";
import { BARDCAST_GROUP_SCOPE, BARDCAST_SCOPE, CAMPAIGN_HOST_SCOPE, CAMPAIGN_PLAYER_SCOPE, PLAYER_SPACE_SCOPE, PRIVATE_HOST_SCOPE, PRIVATE_PLAYER_SCOPE } from "./scopes.js";

export interface AtprotoConfig {
  appName: string;
  /** Where sessions and in-flight sign-ins live (D1 on Workers, memory in local Node dev). */
  store: AuthStore;
  /** Seals everything written to `store`. The `SESSION_SECRET` Worker secret. */
  secret: string;
  /**
   * The public origin this instance serves (`https://bardcast.example`), for
   * sessions used outside a request (`auth.restore(did)`). The Worker builds
   * services per origin, so it passes the request's.
   */
  origin?: string;
  /**
   * ES256 private JWKs (JSON) that make Bardcast a confidential OAuth client,
   * for the much longer sessions an app acting between visits needs. The
   * `OAUTH_PRIVATE_KEY` Worker secret. Without one, Bardcast is a public client.
   */
  privateKeys?: string[];
  /**
   * Serialises session restores per DID across isolates, so two requests
   * can't both spend the same refresh token and sign the player out. On
   * Workers, `durableObjectLock(env.AUTH_LOCK)`; without one (local Node dev)
   * restores are serialised within the one process.
   */
  requestLock?: AtprotoAuthOptions["requestLock"];
  /** Whether someone may host campaigns, and so is asked to let Bardcast make their spaces. Without it, nobody is. */
  mayHost?: (did: string) => Promise<boolean>;
}

/**
 * Bardcast's AT-Protocol identity layer, on the shared
 * `@phonicfactory/atproto-cf-auth` package (also used by Brad's other Bluesky apps).
 * The package runs the OAuth flow, the session cookie and the stores; this
 * adapter maps its user onto Bardcast's `Player` and mounts its routes at
 * `/atproto`, where the web app expects them.
 *
 * The DID is the durable player identity a character follows across campaigns.
 */
export class AtprotoIdentityProvider implements IdentityProvider {
  readonly auth: AtprotoAuth;

  constructor(config: AtprotoConfig) {
    const mayHost = async ({ did }: { did: string }) => (await config.mayHost?.(did)) ?? false;
    this.auth = createAtprotoAuth({
      appName: config.appName,
      store: config.store,
      secret: config.secret,
      basePath: "/atproto",
      redirectTo: "/",
      scope: BARDCAST_SCOPE,
      conditionalScopes: [
        { scope: PLAYER_SPACE_SCOPE },
        { scope: CAMPAIGN_PLAYER_SCOPE },
        { scope: PRIVATE_PLAYER_SCOPE },
        { scope: CAMPAIGN_HOST_SCOPE, when: mayHost },
        { scope: PRIVATE_HOST_SCOPE, when: mayHost },
      ],
      extraScopes: [BARDCAST_GROUP_SCOPE],
      ...(config.origin !== undefined ? { origin: config.origin } : {}),
      ...(config.privateKeys?.length ? { privateKeys: config.privateKeys } : {}),
      ...(config.requestLock !== undefined ? { requestLock: config.requestLock } : {}),
    });
  }

  // --- IdentityProvider port -------------------------------------------------

  async resolveSession(headers: Headers): Promise<Player | null> {
    // getUser only reads the cookie header; the URL is a placeholder.
    const user = await this.auth.getUser(new Request("https://bardcast.invalid/", { headers }));
    if (!user) return null;
    return {
      did: user.did,
      createdAt: user.signedInAt,
      ...(user.handle !== undefined ? { handle: user.handle } : {}),
    };
  }

  async findAccount(input: string): Promise<{ did: string; handle: string } | null> {
    const handle = normalizeHandle(input);
    if (handle.startsWith("did:") || !isValidHandle(handle)) return null;
    const url = new URL("https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle");
    url.searchParams.set("handle", handle);
    const res = await fetch(url, { signal: AbortSignal.timeout(8_000) });
    // How it says nobody has it.
    if (res.status === 400) return null;
    const did = res.ok ? ((await res.json()) as { did?: unknown }).did : undefined;
    if (typeof did !== "string" || !did.startsWith("did:")) throw new Error(`Looking up a handle answered ${res.status}`);
    return { did, handle };
  }

  async tokenForPlayer(did: string): Promise<string> {
    return `bardcast-did:${did}`;
  }

  // --- OAuth HTTP routes (mounted at /atproto) -------------------------------

  /** login, callback, logout, session and client-metadata.json; see the package README. */
  routes(): Hono {
    const app = new Hono();
    app.all("*", async (c) => (await this.auth.handle(c.req.raw)) ?? c.notFound());
    return app;
  }
}


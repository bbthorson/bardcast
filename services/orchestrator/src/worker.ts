import type { DurableObjectNamespaceLike } from "@phonicfactory/atproto-cf-auth/server";
import type { Hono } from "hono";
import { buildServices, migrateD1, type D1Database, type R2Bucket, type WorkersAiBinding } from "./adapters/index.js";
import { watching } from "./adapters/live-room.js";
import { createApp } from "./app.js";
import type { CoreServices } from "./ports/index.js";
import { deleteForGood, forgetWaiting, freeStuckChapters, publishDueCharacters, recheckSpaces, reportFailure, settleAccess, startMissingChats } from "./use-cases/index.js";

// The Durable Object behind sign-in's refresh lock (`AUTH_LOCK` in wrangler.jsonc).
export { AuthLock } from "@phonicfactory/atproto-cf-auth/server";
// The one behind watching a campaign, or a character being made (`LIVE`).
export { LiveRoom } from "./adapters/live-room.js";

/**
 * Cloudflare Workers entry. The `bardcast` Worker serves the apps/web assets
 * and, for `/api/*`, `/atproto/*`, `/xrpc/*` and
 * `/healthz` (`run_worker_first` in the root `wrangler.jsonc`), this
 * orchestrator. One origin means the session cookie is first-party: no
 * `SameSite=None`, no third-party cookie blocking.
 *
 * `src/index.ts` stays the Node entry for local development.
 */
export interface Env {
  DB: D1Database;
  ASSETS: { fetch(request: Request): Promise<Response> };
  /** Native Workers AI binding for Clef (`"ai": { "binding": "AI" }` in wrangler.jsonc). */
  AI?: WorkersAiBinding;
  /** R2 bucket for rendered chapter MP3s (`r2_buckets` in wrangler.jsonc). */
  AUDIO_BUCKET?: R2Bucket;
  /** Seals sign-in sessions in D1. Set with `wrangler secret put SESSION_SECRET`. */
  SESSION_SECRET?: string;
  /**
   * ES256 private JWK (JSON, with a `kid`) that makes sign-in a confidential
   * OAuth client, for longer sessions. Optional. Set with
   * `wrangler secret put OAUTH_PRIVATE_KEY`; see docs/hosting.md.
   */
  OAUTH_PRIVATE_KEY?: string;
  /**
   * ES256 private JWK (JSON) that signs alerts. Optional: without it nobody is
   * offered alerts. Changing it turns off every alert already on. See docs/hosting.md.
   */
  VAPID_PRIVATE_KEY?: string;
  /**
   * DIDs of whoever runs Bardcast, separated by commas: they see what has failed
   * and can be alerted. Set with `wrangler secret put BARDCAST_OPERATORS`.
   */
  BARDCAST_OPERATORS?: string;
  /**
   * Durable Object namespace for class `AuthLock`: one lock per player DID, so
   * isolates in any location never refresh the same session at once (a
   * refresh token is single-use; the loser would be signed out).
   */
  AUTH_LOCK?: DurableObjectNamespaceLike;
  /** Durable Object namespace for class `LiveRoom`: one per campaign and per character being made, holding its watchers' sockets. */
  LIVE?: { idFromName(name: string): unknown; get(id: never): { fetch(input: string | Request, init?: RequestInit): Promise<Response> } };
  /** The version answering (`version_metadata` in wrangler.jsonc). */
  VERSION?: { id: string };
  APP_NAME?: string;
  ANTIPHONY_BASE_URL?: string;
  /** ES256 P-256 private key (PEM or JWK) for AT Protocol signed service-auth JWTs to Antiphony. */
  ANTIPHONY_SERVICE_AUTH_KEY?: string;
  /** Target Antiphony service DID (`aud`, defaults to `did:web:api.antiphony.dev`). */
  ANTIPHONY_SERVICE_DID?: string;
  /** Key fragment in Bardcast's DID doc for Antiphony service-auth (defaults to `atproto`). */
  ANTIPHONY_SERVICE_AUTH_KID?: string;
  ELEVENLABS_API_KEY?: string;
  ELEVENLABS_NARRATOR_VOICE_ID?: string;
  ELEVENLABS_STOCK_VOICE_IDS?: string;
  CLOUDFLARE_ACCOUNT_ID?: string;
  CLOUDFLARE_AI_TOKEN?: string;
  DECISION_MODEL?: string;
  /** Claude, for the NarrativeWriter. Without it the writer is a stub. */
  ANTHROPIC_API_KEY?: string;
  /** Defaults to Claude Opus 5.5. */
  NARRATIVE_MODEL?: string;
  /** Send text-to-speech, Clef and Claude through this Cloudflare AI Gateway (needs CLOUDFLARE_ACCOUNT_ID). */
  AI_GATEWAY_ID?: string;
  /** Only for an authenticated gateway. */
  AI_GATEWAY_TOKEN?: string;
  /**
   * Bardcast's DID, the authority of its spaces. Turns on
   * `com.atproto.managedspace.checkAccess` (docs/spaces-beta-readiness.md).
   */
  BARDCAST_DID?: string;
  /** Bouncer's DID: who DMs' PDSes ask about new campaign spaces (docs/spaces-beta-readiness.md). Unset, they ask Bardcast. */
  BOUNCER_DID?: string;
  /** How often one address may look up an invite, which nobody has to sign in for. */
  INVITE_LOOKUPS?: { limit(of: { key: string }): Promise<{ success: boolean }> };
}

let migrated: Promise<void> | undefined;

/**
 * One app per origin, so links the orchestrator builds (engagement deep links)
 * point at the origin the request came in on. Sign-in handles origins itself.
 * All state is in D1.
 */
const apps = new Map<string, { svc: CoreServices; app: Hono }>();

function appFor(origin: string, env: Env): { svc: CoreServices; app: Hono } {
  let built = apps.get(origin);
  if (!built) {
    const svc = buildServices({
      d1: env.DB,
      ...(env.AUDIO_BUCKET !== undefined ? { r2AudioBucket: env.AUDIO_BUCKET } : {}),
      ...(env.AI !== undefined ? { ai: env.AI } : {}),
      auth: "atproto",
      appBaseUrl: `${origin}/`,
      orchestratorBaseUrl: origin,
      antiphonyBaseUrl: env.ANTIPHONY_BASE_URL ?? "https://api.antiphony.dev",
      ...(env.SESSION_SECRET !== undefined ? { sessionSecret: env.SESSION_SECRET } : {}),
      ...(env.APP_NAME !== undefined ? { appName: env.APP_NAME } : {}),
      ...(env.OAUTH_PRIVATE_KEY !== undefined ? { oauthPrivateKey: env.OAUTH_PRIVATE_KEY } : {}),
      ...(env.VAPID_PRIVATE_KEY !== undefined ? { vapidPrivateKey: env.VAPID_PRIVATE_KEY } : {}),
      ...(env.BARDCAST_OPERATORS !== undefined ? { operators: env.BARDCAST_OPERATORS } : {}),
      ...(env.AUTH_LOCK !== undefined ? { authLock: env.AUTH_LOCK } : {}),
      ...(env.LIVE !== undefined ? { liveRooms: env.LIVE } : {}),
      ...(env.ANTIPHONY_SERVICE_AUTH_KEY !== undefined
        ? { antiphonyServiceAuthKey: env.ANTIPHONY_SERVICE_AUTH_KEY }
        : {}),
      ...(env.ANTIPHONY_SERVICE_DID !== undefined ? { antiphonyServiceDid: env.ANTIPHONY_SERVICE_DID } : {}),
      ...(env.ANTIPHONY_SERVICE_AUTH_KID !== undefined
        ? { antiphonyServiceAuthKid: env.ANTIPHONY_SERVICE_AUTH_KID }
        : {}),
      ...(env.ELEVENLABS_API_KEY !== undefined ? { elevenLabsApiKey: env.ELEVENLABS_API_KEY } : {}),
      ...(env.ELEVENLABS_NARRATOR_VOICE_ID !== undefined
        ? { defaultNarratorVoiceId: env.ELEVENLABS_NARRATOR_VOICE_ID }
        : {}),
      ...(env.ELEVENLABS_STOCK_VOICE_IDS !== undefined ? { stockVoiceIds: env.ELEVENLABS_STOCK_VOICE_IDS } : {}),
      ...(env.CLOUDFLARE_ACCOUNT_ID !== undefined ? { cloudflareAccountId: env.CLOUDFLARE_ACCOUNT_ID } : {}),
      ...(env.CLOUDFLARE_AI_TOKEN !== undefined ? { cloudflareAiToken: env.CLOUDFLARE_AI_TOKEN } : {}),
      ...(env.DECISION_MODEL !== undefined ? { decisionModel: env.DECISION_MODEL } : {}),
      ...(env.AI_GATEWAY_ID !== undefined ? { aiGatewayId: env.AI_GATEWAY_ID } : {}),
      ...(env.ANTHROPIC_API_KEY !== undefined ? { anthropicApiKey: env.ANTHROPIC_API_KEY } : {}),
      ...(env.NARRATIVE_MODEL !== undefined ? { narrativeModel: env.NARRATIVE_MODEL } : {}),
      ...(env.AI_GATEWAY_TOKEN !== undefined ? { aiGatewayToken: env.AI_GATEWAY_TOKEN } : {}),
      ...(env.BOUNCER_DID?.startsWith("did:web:") ? { bouncerDid: env.BOUNCER_DID as `did:web:${string}` } : {}),
      ...(env.BARDCAST_DID?.startsWith("did:") ? { appDid: env.BARDCAST_DID as `did:${string}` } : {}),
    });
    built = { svc, app: createApp(svc, { allowedOrigins: [origin] }) };
    apps.set(origin, built);
  }
  return built;
}

async function ready(env: Env): Promise<void> {
  migrated ??= migrateD1(env.DB).catch((err: unknown) => {
    migrated = undefined; // retry on the next request rather than wedge the isolate
    throw err;
  });
  await migrated;
}

export function isApiPath(pathname: string): boolean {
  return (
    pathname === "/healthz" ||
    pathname === "/.well-known/did.json" ||
    pathname.startsWith("/api/") ||
    pathname.startsWith("/atproto/") ||
    pathname.startsWith("/xrpc/")
  );
}

/** Have Antiphony tell us things. Every time, so it finds out by itself if we move or it forgets. */
const subscribeToAntiphony = async (svc: CoreServices): Promise<void> => svc.antiphonyEvents?.subscribe();

export default {
  async fetch(request: Request, env: Env, ctx: unknown): Promise<Response> {
    const url = new URL(request.url);
    if (!isApiPath(url.pathname)) {
      return env.ASSETS.fetch(request);
    }

    if (url.pathname.startsWith("/api/invites/") && env.INVITE_LOOKUPS) {
      const { success } = await env.INVITE_LOOKUPS.limit({ key: request.headers.get("cf-connecting-ip") ?? "unknown" });
      if (!success) return Response.json({ error: "too_many", message: "That's a lot of tries. Wait a minute, then try again." }, { status: 429 });
    }

    let app: Hono;
    try {
      ({ app } = appFor(url.origin, env));
      await ready(env);
    } catch (err) {
      console.error("[worker] failed to initialize orchestrator:", err);
      return Response.json({ error: "server_not_configured", message: "Service temporarily unavailable." }, { status: 503 });
    }
    // Hono's fetch takes (request, env, executionCtx).
    const res = await app.fetch(request, env, ctx as never);
    // The app has said whether they may watch; the socket itself goes to its room.
    const room = res.ok && env.LIVE && watching(request);
    if (room) return env.LIVE!.get(env.LIVE!.idFromName(room) as never).fetch(request);
    if (url.pathname !== "/healthz" || !env.VERSION) return res;
    // The check after a deploy (.github/scripts/check-live.sh) waits for the new version to answer.
    const headers = new Headers(res.headers);
    headers.set("x-bardcast-version", env.VERSION.id);
    return new Response(res.body, { status: res.status, headers });
  },

  /** The schedule in wrangler.jsonc (`triggers.crons`). */
  async scheduled(_event: unknown, env: Env): Promise<void> {
    await ready(env);
    const origin = env.BARDCAST_DID?.startsWith("did:web:") ? `https://${env.BARDCAST_DID.slice("did:web:".length)}` : "https://bardcast.app";
    const { svc } = appFor(origin, env);
    // One failing doesn't stop the other.
    // It runs every 15 minutes, and rechecking spaces is hourly.
    const jobs = [freeStuckChapters, publishDueCharacters, forgetWaiting, settleAccess, deleteForGood, startMissingChats, subscribeToAntiphony, ...(new Date().getUTCMinutes() < 15 ? [recheckSpaces] : [])];
    for (const job of jobs) await job(svc).catch((err: unknown) => reportFailure(svc, "server", job.name, err));
  },
};

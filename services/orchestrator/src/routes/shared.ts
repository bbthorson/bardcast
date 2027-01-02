import { isAllowedAudioMimeType, MAX_AUDIO_UPLOAD_BYTES, type Campaign, type Player } from "@bardcast/domain";
import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { AtprotoIdentityProvider } from "../adapters/atproto/identity-provider.js";
import type { CoreServices } from "../ports/index.js";
import { AccountError, campaignRole, LeavingError, PeopleError, restingFor, SeatError, type CampaignRole } from "../use-cases/index.js";

export const SEAT_ERROR_STATUS = { not_found: 404, forbidden: 403, conflict: 409 } as const;

export const LeaveSchema = z.object({ deleteRecordings: z.boolean().optional() });

/** What to answer when who's in something, or what's in it, couldn't be changed. Anything else is thrown again. */
export function refusal(c: Context, err: unknown): Response {
  if (err instanceof AccountError) return c.json({ error: "conflict", message: err.message }, 409);
  if (err instanceof SeatError || err instanceof LeavingError || err instanceof PeopleError) return c.json({ error: err.code, message: err.message }, SEAT_ERROR_STATUS[err.code]);
  throw err;
}

export async function resolvePlayer(c: Context, svc: CoreServices): Promise<Player | null> {
  const session = await svc.identity.resolveSession(c.req.raw.headers);
  if (session) return session;

  // Dev and test only: with real sign-in on, a header anyone can send must not
  // name the caller.
  if (svc.identity instanceof AtprotoIdentityProvider) return null;

  const actingDid = c.req.header("X-Acting-Did") || c.req.header("x-acting-did");
  if (actingDid && actingDid.startsWith("did:")) {
    return { did: actingDid, createdAt: new Date().toISOString() };
  }

  return null;
}

/** Finish something after answering, so nobody waits for it. */
export function afterAnswering(c: Context, work: Promise<void>): void {
  const done = work.catch((err: unknown) => console.error("[after answering]", err));
  try {
    c.executionCtx.waitUntil(done);
  } catch {
    // Not on Workers: Node sees it through by itself.
  }
}

/** Keep going if they close the app or their phone locks: what they're waiting for will be there when they're back. */
export function seeItThrough<T>(c: Context, work: Promise<T>): Promise<T> {
  // Whoever awaits the work deals with it failing.
  afterAnswering(c, work.then(() => undefined, () => undefined));
  return work;
}

/** Validate an uploaded audio blob against the 90-second / 5 MiB bound and MIME allowlist. */
export function validateAudioBlob(blob: Blob): string | null {
  if (blob.size <= 0) return "audio file must not be empty";
  if (blob.size > MAX_AUDIO_UPLOAD_BYTES) {
    return `audio file exceeds maximum size of ${MAX_AUDIO_UPLOAD_BYTES} bytes (90-second cap)`;
  }
  if (!isAllowedAudioMimeType(blob.type)) {
    return `unsupported audio content-type: ${blob.type}`;
  }
  return null;
}

/**
 * Gate a campaign route on membership in the campaign's AT-Protocol space.
 * Uses the exact same `campaignRole` rule that `com.atproto.managedspace.checkAccess`
 * answers to space hosts.
 */
export async function requireCampaignMember(
  c: Context,
  svc: CoreServices,
  campaignId: string,
  /** Once a campaign has ended, nothing but reading it goes through unless the route says so. */
  opts: { dmOnly?: boolean; evenIfEnded?: boolean; /** Something there is to do on a road, which is only talking. */ onRoad?: boolean } = {},
): Promise<{ player: Player; campaign: Campaign; role: CampaignRole } | Response> {
  const player = await resolvePlayer(c, svc);
  if (!player) {
    return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
  }
  const campaign = await svc.store.getCampaign(campaignId);
  if (!campaign) {
    return c.json({ error: "not_found", message: `Campaign ${campaignId} not found` }, 404);
  }
  const role = campaignRole(campaign, player.did);
  if (!role) {
    return c.json({ error: "forbidden", message: "Only members of this campaign space can access it." }, 403);
  }
  if (opts.dmOnly && role !== "dm") {
    return c.json({ error: "forbidden", message: "Only the campaign DM can perform this action." }, 403);
  }
  if (campaign.endedAt && c.req.method !== "GET" && !opts.evenIfEnded) {
    return c.json({ error: "ended", message: "This campaign has ended. You can still listen to everything in it." }, 409);
  }
  if (campaign.road && c.req.method !== "GET") {
    if (!opts.onRoad) return c.json({ error: "conflict", message: "There's no DM on the road, so that can't be done here." }, 409);
    const instead = await restingFor(svc, campaignId);
    if (instead) return c.json({ error: "resting", message: `The road's quiet while ${instead.campaign.title} is running.` }, 409);
  }
  return { player, campaign, role };
}

/** A recording passed on, for somebody who isn't told where it's kept. Nothing keeps a copy: it can be taken down. */
export function passOn(c: Context, recording: Response | null): Response {
  if (!recording) return c.json({ error: "not_found", message: "That isn't there any more." }, 404);
  const headers = new Headers({ "cache-control": "no-store", "x-content-type-options": "nosniff" });
  for (const name of ["content-type", "content-length", "content-range", "accept-ranges"]) {
    const value = recording.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(recording.body, { status: recording.status, headers });
}

/** Uploads are capped before they're read. */
export const audioBodyLimit = bodyLimit({
  maxSize: Math.ceil(MAX_AUDIO_UPLOAD_BYTES * 1.4),
  onError: (c) =>
    c.json(
      { error: "payload_too_large", message: "Audio upload exceeds the 90-second / 5 MB limit." },
      413,
    ),
});

/** What whoever may not host is told, before anything's made or paid for. */
export const notAHost = (c: Context): Response => c.json({ error: "not_a_host", message: "Hosting is by invitation for now." }, 403);

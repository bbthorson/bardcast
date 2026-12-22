import type { CoreServices } from "./ports/index.js";
import {
  advanceCreation,
  answerCreation,
  charactersOf,
  checkReadiness,
  confirmCharacter,
  confirmName,
  CreationError,
  currentSheet,
  getCreation,
  getVoiceProfile,
  grantVoiceConsent,
  linkVoicePvc,
  listCreations,
  pickAttribute,
  proposeCharacter,
  questionAudio,
  resolveCharacterVoice,
  reviseLine,
  reportFailure,
  revokeVoice,
  startCreation,
  listAnswers,
  listSecrets,
  tellSecret,
  listPromptsWithAnswers,
  syncCampaignReplies,
  trainVoiceIvc,
  VoiceError,
  ChapterError,
  draftChapterScript,
  generateChapter,
  ingestReplies,
  NotReadyError,
  partyOf,
  planChapterRender,
  renderChapterAudio,
  SeatError,
  takeSeat,
  publishPrompt,
  suggestPrompts,
  addMoment,
  changeMoment,
  currentPlace,
  describePlace,
  draftMoments,
  openPlace,
  PlaceError,
  placeForPlayer,
  removeMoment,
  swapMoment,
  updateChapterScript,
  campaignRole,
  checkSpaceAccess,
  tableCharacterIds,
  lookupRpgActor,
  importRpgActorCharacter,
  RpgActorImportError,
  syncCharacterToRpgActor,
  GroupUseCaseError,
  joinCampaignGroup,
  leaveCampaignGroup,
  linkCampaignGroup,
  lookupGroup,
  type CampaignRole,
} from "./use-cases/index.js";
import { AntiphonyError } from "./ports/antiphony-gateway.js";
import { GroupHostError, RpgActorWriteError, ServiceAuthError } from "./ports/index.js";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { z } from "zod";
import {
  AbilityScores,
  armorClassOf,
  attacksOf,
  AtUri,
  BackgroundIncreases,
  campaignSpace,
  ChapterVisibility,
  whisperSpace,
  Did,
  isAllowedAudioMimeType,
  managingAppRef,
  MAX_AUDIO_UPLOAD_BYTES,
  AppFailureReport,
  FailureKind,
  HeardBy,
  Moment,
  PromptIntent,
  ReadinessPreset,
  openBehavior,
  Place,
  PushSubscription,
  parseSpaceRef,
  playSeat,
  playSheet,
  ReadinessThresholds,
  ScriptLine,
  SealImprint,
  SrdClass,
  type Campaign,
  type PlayedSeat,
  type Player,
} from "@bardcast/domain";
import { AtprotoIdentityProvider } from "./adapters/atproto/identity-provider.js";
import { chapterAudioKey } from "./adapters/r2-audio-storage.js";

const CreateCampaignSchema = z.object({
  title: z.string().min(1).max(200),
  premise: z.string().max(5000).optional(),
  calendar: z.string().max(80).optional(),
  groupDid: Did.optional(),
});

const CampaignRulesSchema = z.object({ readiness: ReadinessPreset.optional() });

const LinkCampaignGroupSchema = z.object({
  groupDid: Did.nullable(),
});

const PublishPromptSchema = z.object({
  title: z.string().min(1).max(300),
  scene: z.string().max(3000).optional(),
  audience: z.array(z.string()).default([]),
  heardBy: HeardBy.default("dm"),
  intent: PromptIntent.default("story"),
});

const DescribePlaceSchema = Place.pick({ name: true, aim: true }).partial();

const AddMomentSchema = Moment.pick({ title: true, scene: true, audience: true, heardBy: true, intent: true }).extend({
  spot: Moment.shape.spot.optional(),
});

/** No defaults here: a field left out stays as it was. */
const ChangeMomentSchema = z.object({
  title: Moment.shape.title.optional(),
  scene: Moment.shape.scene,
  audience: z.array(z.string().min(1).max(256)).max(32).optional(),
  heardBy: HeardBy.optional(),
  spot: Moment.shape.spot.optional(),
  status: Moment.shape.status.optional(),
});

const PLACE_ERROR_STATUS = { not_found: 404, conflict: 409, invalid: 400, unavailable: 503 } as const;

const ReplyFieldsSchema = z.object({
  promptUri: AtUri,
  intent: PromptIntent.default("story"),
  text: z.string().max(5000).optional(),
});

const ReplyJsonSchema = ReplyFieldsSchema.extend({
  audioBase64: z.string().min(1).max(Math.ceil(MAX_AUDIO_UPLOAD_BYTES * 1.4)),
  mimeType: z.string().max(120).optional(),
});

const IngestRepliesSchema = z.object({
  antiphonyPromptUri: AtUri,
  intent: PromptIntent.default("story"),
});

const GenerateChapterSchema = z.object({
  characterIds: z.array(z.string()).min(1),
  directorNote: z.string().max(2000).optional(),
  thresholds: ReadinessThresholds.optional(),
  mode: z.enum(["full", "script_only"]).default("full"),
  visibility: ChapterVisibility.optional(),
  promptUris: z.array(AtUri).max(32).optional(),
});

const UpdateChapterScriptSchema = z.object({
  title: z.string().min(1).max(300).optional(),
  script: z.array(ScriptLine).max(4096).optional(),
  visibility: ChapterVisibility.optional(),
});

const RenderChapterSchema = z.object({
  characterIds: z.array(z.string()).optional(),
  visibility: ChapterVisibility.optional(),
  publishToAntiphony: z.boolean().optional(),
});

const CHAPTER_ERROR_STATUS = { not_found: 404, conflict: 409 } as const;

const LinkPvcSchema = z.object({
  sharingLink: z.string().min(1).max(500),
});

const TrainIvcSchema = z.object({
  force: z.boolean().optional(),
});

const VOICE_ERROR_STATUS = { conflict: 409, invalid: 400 } as const;

const JoinCampaignSchema = z.object({
  code: z.string().min(1).max(64),
  /** The character to bring. Without it the player joins the party and picks one later. */
  characterId: z.string().min(1).max(128).optional(),
});

const TakeSeatSchema = z.object({ characterId: z.string().min(1).max(128) });

const SEAT_ERROR_STATUS = { not_found: 404, forbidden: 403, conflict: 409 } as const;

const PickAttributeSchema = z.object({ attribute: z.string().min(1).max(40), value: z.string().min(1).max(60) });
const ConfirmNameSchema = z.object({ name: z.string().min(1).max(120) });
const ReviseLineSchema = z.object({
  line: z.discriminatedUnion("field", [
    z.object({ field: z.literal("concept") }),
    z.object({ field: z.literal("quote") }),
    z.object({ field: z.literal("quirk"), index: z.number().int().min(0) }),
    z.object({ field: z.literal("drive"), index: z.number().int().min(0) }),
  ]),
});
const ConfirmCharacterSchema = z.object({
  abilities: AbilityScores,
  backgroundIncreases: BackgroundIncreases,
});

const CREATION_ERROR_STATUS = { not_found: 404, forbidden: 403, conflict: 409, invalid: 400 } as const;

const ImportRpgActorSchema = z.object({
  displayName: z.string().min(1).max(120),
  class: SrdClass.optional(),
  abilities: AbilityScores.optional(),
  species: z.string().max(60).optional(),
  background: z.string().max(60).optional(),
  concept: z.string().max(300).optional(),
  pronouns: z.string().max(40).optional(),
  drives: z.array(z.string().max(200)).max(32).optional(),
  quirks: z.array(z.string().max(200)).max(8).optional(),
});

const SyncRpgActorSchema = z.object({
  characterId: z.string().min(1).max(128),
  targets: z.array(z.enum(["dnd", "bardcast"])).min(1).max(2).optional(),
});

const RPG_ACTOR_ERROR_STATUS = { unavailable: 501, not_found: 404, forbidden: 403, invalid: 400 } as const;
const RPG_ACTOR_WRITE_ERROR_STATUS = { unauthorized: 401, scope_missing: 403, upstream: 502 } as const;
const GROUP_ERROR_STATUS = { unavailable: 501, not_found: 404, forbidden: 403, invalid: 400 } as const;
const GROUP_HOST_ERROR_STATUS = {
  unauthorized: 401,
  scope_missing: 403,
  not_found: 404,
  join_closed: 403,
  forbidden: 403,
  upstream: 502,
} as const;

async function resolvePlayer(c: Context, svc: CoreServices): Promise<Player | null> {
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

/** The method a space host calls on its managing app (Spaces, November 12 protocol). */
const CHECK_ACCESS = "com.atproto.managedspace.checkAccess";

/** An XRPC error body: `{ error, message }`, which atproto clients read. */
function xrpcError(c: Context, status: 400 | 401 | 403 | 500 | 501, error: string, message: string) {
  return c.json({ error, message }, status);
}

/** We couldn't answer (the store, or the issuer's DID document): a failure, never a denial. */
function couldNotDecide(c: Context, err: unknown) {
  console.error(`${CHECK_ACCESS} could not decide:`, err);
  return xrpcError(c, 500, "InternalServerError", "could not decide");
}

/** Invite codes expire after 14 days. */
const INVITE_TTL_MS = 14 * 24 * 60 * 60 * 1000;

/** 64-bit random uppercase hex invite code (16 chars). */
function mintInviteCode(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

function isInviteExpired(invite: { createdAt?: string }, nowMs: number): boolean {
  if (!invite.createdAt) return false;
  const created = Date.parse(invite.createdAt);
  return Number.isFinite(created) && nowMs - created > INVITE_TTL_MS;
}

/** Validate an uploaded audio blob against the 90-second / 5 MiB bound and MIME allowlist. */
function validateAudioBlob(blob: Blob): string | null {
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
async function requireCampaignMember(
  c: Context,
  svc: CoreServices,
  campaignId: string,
  opts: { dmOnly?: boolean } = {},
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
  return { player, campaign, role };
}

export interface CreateAppOptions {
  /** Origins allowed to make credentialed cross-origin requests. */
  allowedOrigins?: string[];
}

/**
 * The orchestrator's HTTP surface. One thin handler per use-case — validate,
 * delegate, serialize. No vendor SDKs directly; ports and adapters throughout.
 */
export function createApp(svc: CoreServices, opts: CreateAppOptions = {}): Hono {
  const app = new Hono();
  const allowedOrigins = new Set(opts.allowedOrigins ?? []);

  const audioBodyLimit = bodyLimit({
    maxSize: Math.ceil(MAX_AUDIO_UPLOAD_BYTES * 1.4),
    onError: (c) =>
      c.json(
        { error: "payload_too_large", message: "Audio upload exceeds the 90-second / 5 MB limit." },
        413,
      ),
  });

  app.onError(async (err, c) => {
    const kind = err instanceof AntiphonyError ? "recording" : c.req.path.startsWith("/api/voice") ? "voice_clone" : "server";
    await reportFailure(svc, kind, `${c.req.method} ${c.req.path}`, err);
    if (err instanceof AntiphonyError) {
      return c.json({ error: err.code ?? "antiphony_error", message: err.message }, 502);
    }
    return c.json({ error: "internal_error", message: "Internal server error." }, 500);
  });

  // CORS middleware for configured web/player origins only (never reflect arbitrary origins with credentials).
  app.use(
    "*",
    cors({
      origin: (origin) => (origin && allowedOrigins.has(origin) ? origin : ""),
      credentials: true,
      allowHeaders: ["Content-Type", "Authorization", "X-Acting-Did", "Cookie"],
      allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    }),
  );

  app.get("/healthz", (c) => c.json({ ok: true, service: "bardcast-orchestrator" }));

  // Bardcast's did:web document (`did:web:bardcast.app`).
  app.get("/.well-known/did.json", async (c) => {
    const getDidDocument = svc.managingApp?.getDidDocument;
    if (!getDidDocument) {
      return c.json({ error: "not_found", message: "DID document is not configured." }, 404);
    }
    const doc = await getDidDocument();
    return c.json(doc, 200, { "Cache-Control": "public, max-age=300" });
  });

  // --- Bardcast as a managing app (atproto Spaces) ----------------------------

  /**
   * `com.atproto.managedspace.checkAccess`: a space host asks whether an
   * account may read or write a space that names Bardcast as its managing app
   * (`com.atproto.managedspace.policy`). Service auth only, signed as the
   * space's authority, with `aud` = Bardcast's `managingApp` reference and
   * `lxm` = this method.
   *
   * Only 200 is an answer. Every other status, and a timeout, the host reports
   * as `UpstreamFailure`, which is not a denial: so this route never answers
   * `{ read: false, write: false }` for anything but a decision.
   */
  app.get(`/xrpc/${CHECK_ACCESS}`, async (c) => {
    const managing = svc.managingApp;
    if (!managing) return xrpcError(c, 501, "MethodNotImplemented", "Bardcast manages no spaces here yet");

    const auth = c.req.header("authorization");
    if (!auth?.startsWith("Bearer ")) return xrpcError(c, 401, "AuthenticationRequired", "service auth required");
    let iss: string;
    try {
      ({ iss } = await managing.serviceAuth.verify(auth.slice("Bearer ".length), {
        aud: managingAppRef(managing.appDid),
        lxm: CHECK_ACCESS,
      }));
    } catch (err) {
      if (err instanceof ServiceAuthError) return xrpcError(c, 401, err.code, err.message);
      return couldNotDecide(c, err);
    }

    const space = parseSpaceRef(c.req.query("space") ?? "");
    if (!space) return xrpcError(c, 400, "InvalidRequest", "space must be a space reference");
    const repo = c.req.query("repo");
    if (repo !== undefined && !Did.safeParse(repo).success) return xrpcError(c, 400, "InvalidRequest", "repo must be a DID");
    // Only the space's own authority (its host signs as it) may ask about it.
    if (iss !== space.authority) return xrpcError(c, 403, "NotAuthorized", "only the space's authority may check access to it");

    const clientId = c.req.query("clientId");
    try {
      return c.json(
        await checkSpaceAccess(svc, {
          space,
          appDid: managing.appDid,
          ...(repo !== undefined ? { repo } : {}),
          ...(clientId !== undefined ? { clientId } : {}),
        }),
      );
    } catch (err) {
      return couldNotDecide(c, err);
    }
  });

  // AT-Proto OAuth routes
  if (svc.identity instanceof AtprotoIdentityProvider) {
    app.route("/atproto", svc.identity.routes());
  }

  // --- Campaign Lifecycle Endpoints ------------------------------------------

  // List campaigns the signed-in player is a space member of (DM or party).
  app.get("/api/campaigns", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) {
      return c.json({ error: "unauthorized", message: "Sign-in required to list campaigns." }, 401);
    }
    const campaigns = await svc.store.listCampaigns({ did: player.did });
    return c.json({ campaigns });
  });

  // Create a new campaign (creator becomes DM) and provision its AT-Protocol space.
  app.post("/api/campaigns", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) {
      return c.json({ error: "unauthorized", message: "Sign-in required to create a campaign." }, 401);
    }

    const raw = await c.req.json().catch(() => null);
    const parsed = CreateCampaignSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    }

    const id = `campaign.${crypto.randomUUID().slice(0, 8)}`;
    const now = svc.clock().toISOString();

    const campaign: Campaign = {
      title: parsed.data.title,
      dm: player.did,
      ...(parsed.data.premise ? { premise: parsed.data.premise } : {}),
      ...(parsed.data.calendar ? { calendar: parsed.data.calendar } : {}),
      ...(parsed.data.groupDid ? { groupDid: parsed.data.groupDid } : {}),
      party: [],
      createdAt: now,
    };

    await svc.antiphony.ensureSpace(campaignSpace(id));
    await svc.store.putCampaign(id, campaign);
    return c.json({ id, campaign }, 201);
  });

  // --- Atmosphere Groups (org.atgrp.*) --------------------------------------

  // Look up an Atmosphere Group's public metadata (org.atgrp.about + config)
  app.get("/api/groups/:did", async (c) => {
    const parsed = Did.safeParse(c.req.param("did"));
    if (!parsed.success) {
      return c.json({ error: "validation_failed", message: "Must be a valid DID." }, 400);
    }
    try {
      const group = await lookupGroup(svc, parsed.data as `did:${string}`);
      if (!group) {
        return c.json({ error: "not_found", message: `Atmosphere Group ${parsed.data} not found.` }, 404);
      }
      return c.json({ group });
    } catch (err) {
      if (err instanceof GroupUseCaseError) {
        return c.json({ error: err.code, message: err.message }, GROUP_ERROR_STATUS[err.code]);
      }
      if (err instanceof GroupHostError) {
        return c.json({ error: err.code, message: err.message }, GROUP_HOST_ERROR_STATUS[err.code]);
      }
      throw err;
    }
  });

  // Link or unlink an Atmosphere Group DID on a campaign (DM-only)
  // The DM's choices about how the campaign runs. A field left out stays as it was.
  app.put("/api/campaigns/:campaignId/rules", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId, { dmOnly: true });
    if (access instanceof Response) return access;
    const parsed = CampaignRulesSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    const campaign: Campaign = { ...access.campaign, ...(parsed.data.readiness ? { readiness: parsed.data.readiness } : {}) };
    await svc.store.putCampaign(campaignId, campaign);
    return c.json({ campaign });
  });

  app.put("/api/campaigns/:campaignId/group", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) {
      return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    }
    const raw = await c.req.json().catch(() => null);
    const parsed = LinkCampaignGroupSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    }
    try {
      const result = await linkCampaignGroup(svc, {
        campaignId: c.req.param("campaignId"),
        actorDid: player.did as `did:${string}`,
        groupDid: parsed.data.groupDid as `did:${string}` | null,
      });
      return c.json(result);
    } catch (err) {
      if (err instanceof GroupUseCaseError) {
        return c.json({ error: err.code, message: err.message }, GROUP_ERROR_STATUS[err.code]);
      }
      if (err instanceof GroupHostError) {
        return c.json({ error: err.code, message: err.message }, GROUP_HOST_ERROR_STATUS[err.code]);
      }
      throw err;
    }
  });

  // Request membership in the campaign's Atmosphere Group (and confirm if immediately joined)
  app.post("/api/campaigns/:campaignId/group/join", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) {
      return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    }
    try {
      const result = await joinCampaignGroup(svc, {
        campaignId: c.req.param("campaignId"),
        playerDid: player.did as `did:${string}`,
      });
      return c.json(result);
    } catch (err) {
      if (err instanceof GroupUseCaseError) {
        return c.json({ error: err.code, message: err.message }, GROUP_ERROR_STATUS[err.code]);
      }
      if (err instanceof GroupHostError) {
        return c.json({ error: err.code, message: err.message }, GROUP_HOST_ERROR_STATUS[err.code]);
      }
      throw err;
    }
  });

  // Leave the campaign's Atmosphere Group and delete membership confirmation
  app.post("/api/campaigns/:campaignId/group/leave", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) {
      return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    }
    try {
      const result = await leaveCampaignGroup(svc, {
        campaignId: c.req.param("campaignId"),
        playerDid: player.did as `did:${string}`,
      });
      return c.json(result);
    } catch (err) {
      if (err instanceof GroupUseCaseError) {
        return c.json({ error: err.code, message: err.message }, GROUP_ERROR_STATUS[err.code]);
      }
      if (err instanceof GroupHostError) {
        return c.json({ error: err.code, message: err.message }, GROUP_HOST_ERROR_STATUS[err.code]);
      }
      throw err;
    }
  });

  // Get campaign details, party, and chapters (space members only)
  app.get("/api/campaigns/:campaignId", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId);
    if (access instanceof Response) return access;

    const [allChapters, heardThrough, dmImprint] = await Promise.all([
      svc.store.listChapters(campaignId),
      svc.store.getHeard(campaignId, access.player.did),
      svc.store.getSealImprint(access.campaign.dm),
    ]);
    const chapters =
      access.role === "dm"
        ? allChapters
        : allChapters.filter((ch) => ch.visibility !== "dm_draft" && ch.status !== "script_ready");
    // Each player and the character they brought (found through their seat).
    const party = await Promise.all(
      (await partyOf(svc, campaignId)).map(async ({ player, id, profile }) => ({
        player,
        id,
        profile,
        imprint: await svc.store.getSealImprint(player),
      })),
    );

    return c.json({ id: campaignId, campaign: access.campaign, chapters, party, dmImprint, heardThrough });
  });

  // This player has started a chapter: it isn't a new episode to them any more.
  app.post("/api/campaigns/:campaignId/heard", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId);
    if (access instanceof Response) return access;

    const parsed = z.object({ chapter: z.number().int().positive() }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    const { chapter } = parsed.data;
    const exists = (await svc.store.listChapters(campaignId)).some(
      (ch) =>
        ch.index === chapter &&
        ch.status === "ready" &&
        (access.role === "dm" || ch.visibility !== "dm_draft"),
    );
    if (!exists) {
      return c.json({ error: "not_found", message: "That chapter hasn't been told." }, 404);
    }
    await svc.store.putHeard(campaignId, access.player.did, chapter);
    return c.body(null, 204);
  });

  // --- Alerts on a player's own devices ---------------------------------------
  const isOperator = (player: Player | null) => Boolean(player && svc.operators?.some((did) => did === player.did));

  app.get("/api/alerts", async (c) =>
    c.json({ publicKey: svc.alerts?.publicKey() ?? null, operator: Boolean(svc.operators?.length) && isOperator(await resolvePlayer(c, svc)) }),
  );

  // --- What went wrong: anyone signed in can report it, only whoever runs Bardcast sees it ---
  app.post("/api/failures", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    const parsed = AppFailureReport.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    const { kind, detail } = parsed.data;
    await reportFailure(svc, kind, `${player.did}: ${detail.slice(0, 80)}`, new Error(detail));
    return c.body(null, 204);
  });

  app.get("/api/failures", async (c) => {
    if (!isOperator(await resolvePlayer(c, svc))) return c.json({ error: "not_found", message: "Not found." }, 404);
    return c.json({ failures: await svc.store.listFailures() });
  });

  app.delete("/api/failures/:kind", async (c) => {
    if (!isOperator(await resolvePlayer(c, svc))) return c.json({ error: "not_found", message: "Not found." }, 404);
    const kind = FailureKind.safeParse(c.req.param("kind"));
    if (!kind.success) return c.json({ error: "not_found", message: "Not found." }, 404);
    await svc.store.deleteFailure(kind.data);
    return c.body(null, 204);
  });

  app.post("/api/alerts/devices", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    if (!svc.alerts) return c.json({ error: "not_configured", message: "Alerts aren't available." }, 501);
    const parsed = PushSubscription.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    if (!svc.alerts.accepts(parsed.data.endpoint)) {
      return c.json({ error: "validation_failed", message: "That isn't a browser's push service." }, 400);
    }
    // No `kinds` means "as this player left it". A device new to them gets episodes only.
    const known = (await svc.store.listPushSubscriptions(player.did)).find((d) => d.endpoint === parsed.data.endpoint);
    const kinds = parsed.data.kinds ?? known?.kinds ?? ["episode"];
    await svc.store.putPushSubscription(player.did, { ...parsed.data, kinds });
    return c.json({ kinds });
  });

  app.delete("/api/alerts/devices", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    const parsed = PushSubscription.pick({ endpoint: true }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    await svc.store.deletePushSubscription(player.did, parsed.data.endpoint);
    return c.body(null, 204);
  });

  // Generate an invite code for a campaign
  app.post("/api/campaigns/:campaignId/invites", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId, { dmOnly: true });
    if (access instanceof Response) return access;

    const code = mintInviteCode();
    await svc.store.createInvite(code, campaignId, access.player.did, svc.clock().toISOString());
    return c.json({ code, campaignId }, 201);
  });

  // Join a campaign via invite code
  app.post("/api/campaigns/join", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) {
      return c.json({ error: "unauthorized", message: "Sign-in required to join a campaign." }, 401);
    }

    const raw = await c.req.json().catch(() => null);
    const parsed = JoinCampaignSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    }

    const invite = await svc.store.getInvite(parsed.data.code.trim().toUpperCase());
    if (!invite || isInviteExpired(invite, svc.clock().getTime())) {
      return c.json({ error: "invalid_invite", message: "Invite code not found or expired." }, 404);
    }

    const campaign = await svc.store.getCampaign(invite.campaignId);
    if (!campaign) {
      return c.json({ error: "not_found", message: "Campaign associated with invite no longer exists." }, 404);
    }

    if (parsed.data.characterId) {
      try {
        const seated = await takeSeat(svc, {
          campaignId: invite.campaignId,
          did: player.did as `did:${string}`,
          characterId: parsed.data.characterId,
        });
        return c.json({ campaignId: invite.campaignId, campaign: await svc.store.getCampaign(invite.campaignId), ...seated });
      } catch (err) {
        if (err instanceof SeatError) return c.json({ error: err.code, message: err.message }, SEAT_ERROR_STATUS[err.code]);
        throw err;
      }
    }

    const playerUri = `at://${player.did}` as const;
    if (!campaign.party.includes(playerUri)) {
      campaign.party.push(playerUri);
      await svc.store.putCampaign(invite.campaignId, campaign);
    }

    return c.json({ campaignId: invite.campaignId, campaign });
  });

  // What an invite leads to, so a player can choose who to bring before joining.
  app.get("/api/invites/:code", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    const invite = await svc.store.getInvite(c.req.param("code").trim().toUpperCase());
    const campaign = invite && !isInviteExpired(invite, svc.clock().getTime()) ? await svc.store.getCampaign(invite.campaignId) : null;
    if (!invite || !campaign) return c.json({ error: "invalid_invite", message: "Invite code not found or expired." }, 404);
    return c.json({
      campaignId: invite.campaignId,
      title: campaign.title,
      startingLevel: campaign.startingLevel ?? 1,
      ...(campaign.characterGuidance ? { characterGuidance: campaign.characterGuidance } : {}),
    });
  });

  // Bring a character to a table you're already at (joined before choosing one).
  app.post("/api/campaigns/:campaignId/seat", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    const parsed = TakeSeatSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    const campaignId = c.req.param("campaignId");
    const campaign = await svc.store.getCampaign(campaignId);
    if (!campaign?.party.includes(`at://${player.did}` as never)) {
      return c.json({ error: "forbidden", message: "Join this table with an invite first." }, 403);
    }
    try {
      return c.json(await takeSeat(svc, { campaignId, did: player.did as `did:${string}`, characterId: parsed.data.characterId }), 201);
    } catch (err) {
      if (err instanceof SeatError) return c.json({ error: err.code, message: err.message }, SEAT_ERROR_STATUS[err.code]);
      throw err;
    }
  });

  // The signed-in player's characters that can take a seat.
  app.get("/api/characters", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    return c.json({ characters: await charactersOf(svc, player.did) });
  });

  // --- rpg.actor interop (read-only PDS lookup + import into Bardcast) --------
  app.get("/api/rpg-actor/me", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    const result = await lookupRpgActor(svc, player.did as `did:${string}`, {
      ...(player.handle ? { displayName: player.handle } : {}),
    });
    return c.json(result);
  });

  app.get("/api/rpg-actor/:did", async (c) => {
    const parsed = Did.safeParse(c.req.param("did"));
    if (!parsed.success) {
      return c.json({ error: "validation_failed", message: "Must be a valid DID." }, 400);
    }
    const result = await lookupRpgActor(svc, parsed.data as `did:${string}`);
    return c.json(result);
  });

  app.post("/api/rpg-actor/import", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    const raw = await c.req.json().catch(() => null);
    const parsed = ImportRpgActorSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    }
    try {
      const imported = await importRpgActorCharacter(svc, {
        playerDid: player.did as `did:${string}`,
        displayName: parsed.data.displayName,
        ...(parsed.data.class !== undefined ? { class: parsed.data.class } : {}),
        ...(parsed.data.abilities !== undefined ? { abilities: parsed.data.abilities } : {}),
        ...(parsed.data.species !== undefined ? { species: parsed.data.species } : {}),
        ...(parsed.data.background !== undefined ? { background: parsed.data.background } : {}),
        ...(parsed.data.concept !== undefined ? { concept: parsed.data.concept } : {}),
        ...(parsed.data.pronouns !== undefined ? { pronouns: parsed.data.pronouns } : {}),
        ...(parsed.data.drives !== undefined ? { drives: parsed.data.drives } : {}),
        ...(parsed.data.quirks !== undefined ? { quirks: parsed.data.quirks } : {}),
      });
      return c.json(imported, 201);
    } catch (err) {
      if (err instanceof RpgActorImportError) {
        return c.json({ error: err.code, message: err.message }, RPG_ACTOR_ERROR_STATUS[err.code]);
      }
      throw err;
    }
  });

  app.post("/api/rpg-actor/sync", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    const raw = await c.req.json().catch(() => null);
    const parsed = SyncRpgActorSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    }
    try {
      const result = await syncCharacterToRpgActor(svc, {
        playerDid: player.did as `did:${string}`,
        characterId: parsed.data.characterId,
        ...(parsed.data.targets !== undefined ? { targets: parsed.data.targets } : {}),
      });
      return c.json(result);
    } catch (err) {
      if (err instanceof RpgActorImportError) {
        return c.json({ error: err.code, message: err.message }, RPG_ACTOR_ERROR_STATUS[err.code]);
      }
      if (err instanceof RpgActorWriteError) {
        return c.json({ error: err.code, message: err.message }, RPG_ACTOR_WRITE_ERROR_STATUS[err.code]);
      }
      throw err;
    }
  });

  // Character detail within a campaign (profile + owned sheet + this campaign's seat + behavior + voice)
  app.get("/api/campaigns/:campaignId/characters/:characterId", async (c) => {
    const campaignId = c.req.param("campaignId");
    const characterId = c.req.param("characterId");

    const access = await requireCampaignMember(c, svc, campaignId);
    if (access instanceof Response) return access;

    const seated = await tableCharacterIds(svc, campaignId);
    if (!seated.has(characterId)) {
      return c.json({ error: "not_found", message: `Character ${characterId} is not in this campaign.` }, 404);
    }

    const [profile, sheet, seat, storedBehavior, voice, allActions, chapters] = await Promise.all([
      svc.store.getCharacter(characterId),
      currentSheet(svc, characterId).then((v) => v?.sheet ?? null),
      svc.store.getSeat(campaignId, characterId),
      svc.store.getBehavior(characterId),
      resolveCharacterVoice(svc, characterId),
      svc.store.listActions(campaignId),
      svc.store.listChapters(campaignId),
    ]);

    if (!profile) {
      return c.json({ error: "not_found", message: `Character ${characterId} not found` }, 404);
    }

    // Quotes come from what a player said, some of it only to a DM. Everyone but
    // the player sees the rest: behavior follows the character between campaigns,
    // so even this DM may not be the one it was said to.
    const owner = profile.player ?? characterId;
    const mine = owner === access.player.did;
    const behavior = storedBehavior && { ...(mine ? storedBehavior : openBehavior(storedBehavior)) };
    delete behavior?.privateExemplars;

    let played: PlayedSeat | null = seat ? playSeat(seat) : null;
    if (!played && sheet) {
      const ps = playSheet(sheet);
      played = {
        ...ps,
        pendingLevels: 0,
        hitPoints: ps.maxHitPoints,
        armorClass: armorClassOf(ps, sheet.equipment).value,
        attacks: attacksOf(ps, sheet.equipment),
        conditions: [],
        items: sheet.equipment,
      };
    }

    const chapterByUri = new Map(
      chapters.map((ch) => [
        `at://chapter.${campaignId}.${ch.index}`,
        { title: ch.title, storyDate: ch.storyDate },
      ]),
    );
    const charUris = new Set([`at://${characterId}`, ...(seat ? [seat.character] : [])]);
    const actions = allActions
      .filter(
        ({ action }) =>
          charUris.has(action.actor) || action.effects.some((effect) => charUris.has(effect.target)),
      )
      .map(({ uri, action }) => {
        const ch = chapterByUri.get(action.chapter);
        return {
          uri,
          action,
          ...(ch?.title ? { chapterTitle: ch.title } : {}),
          ...(ch?.storyDate ? { storyDate: ch.storyDate } : {}),
        };
      });

    return c.json({ characterId, profile, sheet, seat, played, behavior, voice, actions, imprint: await svc.store.getSealImprint(owner) });
  });

  // --- The player's seal, pressed on their device: only its shape comes here ---
  app.get("/api/seal", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    return c.json({ imprint: await svc.store.getSealImprint(player.did) });
  });

  app.post("/api/seal", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    const parsed = z.object({ imprint: SealImprint }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    await svc.store.putSealImprint(player.did, parsed.data.imprint);
    return c.body(null, 204);
  });

  // --- Voice clone lifecycle (keyed by signed-in player DID) -----------------
  app.get("/api/voice", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    const profile = await getVoiceProfile(svc, { did: player.did as `did:${string}` });
    return c.json({ profile });
  });

  app.post("/api/voice/consent", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    const profile = await grantVoiceConsent(svc, { did: player.did as `did:${string}` });
    return c.json({ profile });
  });

  app.post("/api/voice/pvc", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    const raw = await c.req.json().catch(() => null);
    const parsed = LinkPvcSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    }
    try {
      const profile = await linkVoicePvc(svc, {
        did: player.did as `did:${string}`,
        sharingLink: parsed.data.sharingLink,
      });
      return c.json({ profile });
    } catch (err) {
      if (err instanceof VoiceError) {
        return c.json({ error: err.code, message: err.message }, VOICE_ERROR_STATUS[err.code]);
      }
      throw err;
    }
  });

  app.post("/api/voice/ivc", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    const raw = await c.req.json().catch(() => ({}));
    const parsed = TrainIvcSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    }
    try {
      const result = await trainVoiceIvc(svc, {
        did: player.did as `did:${string}`,
        ...(parsed.data.force !== undefined ? { force: parsed.data.force } : {}),
      });
      return c.json(result);
    } catch (err) {
      if (err instanceof VoiceError) {
        return c.json({ error: err.code, message: err.message }, VOICE_ERROR_STATUS[err.code]);
      }
      throw err;
    }
  });

  app.delete("/api/voice", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    const profile = await revokeVoice(svc, { did: player.did as `did:${string}` });
    return c.json({ profile });
  });

  // --- Step 1: List and publish prompts -------------------------------------
  app.get("/api/campaigns/:campaignId/prompts", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId);
    if (access instanceof Response) return access;

    return c.json({ prompts: await listPromptsWithAnswers(svc, campaignId, { did: access.player.did, isDm: access.role === "dm" }) });
  });

  // The recorded answers to one question, as far as this member may hear them.
  app.get("/api/campaigns/:campaignId/answers", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId);
    if (access instanceof Response) return access;

    const answers = await listAnswers(svc, {
      campaignId,
      promptUri: c.req.query("promptUri") ?? "",
      reader: { did: access.player.did, isDm: access.role === "dm" },
    });
    if (!answers) return c.json({ error: "not_found", message: "No such question in this campaign." }, 404);
    // Signed, short-lived links to private recordings.
    c.header("cache-control", "no-store");
    return c.json({ answers });
  });

  app.post("/api/campaigns/:campaignId/prompts", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId, { dmOnly: true });
    if (access instanceof Response) return access;

    const raw = await c.req.json().catch(() => null);
    const parsed = PublishPromptSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    }

    const dmDid = access.player.did as `did:${string}`;
    const promptId = `prompt.${campaignId}.${crypto.randomUUID().slice(0, 8)}`;
    const prompt = await publishPrompt(svc, {
      campaignId,
      promptId,
      title: parsed.data.title,
      ...(parsed.data.scene !== undefined ? { scene: parsed.data.scene } : {}),
      dmDid,
      audience: parsed.data.audience,
      intent: parsed.data.intent,
      heardBy: parsed.data.heardBy,
    });
    return c.json(prompt, 201);
  });

  // --- Places: the tavern and the camp (docs/places.md) ----------------------

  // Where the party is now. The DM gets everything; a player only what's been opened to them.
  app.get("/api/campaigns/:campaignId/place", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId);
    if (access instanceof Response) return access;
    if (access.role === "dm") return c.json({ place: await currentPlace(svc, campaignId) });
    return c.json({ place: await placeForPlayer(svc, { campaignId, did: access.player.did }) });
  });

  /** A change to the place, by its DM. Every one answers with the place as it now stands. */
  const asPlaceDm =
    <T>(schema: z.ZodType<T> | null, change: (input: { campaignId: string; dmDid: `did:${string}`; momentId: string; body: T }) => Promise<Place>) =>
    async (c: Context): Promise<Response> => {
      const campaignId = c.req.param("campaignId")!;
      const access = await requireCampaignMember(c, svc, campaignId, { dmOnly: true });
      if (access instanceof Response) return access;
      const parsed = schema?.safeParse(await c.req.json().catch(() => null));
      if (parsed && !parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
      try {
        const place = await change({
          campaignId,
          dmDid: access.player.did as `did:${string}`,
          momentId: c.req.param("momentId") ?? "",
          body: parsed?.data as T,
        });
        return c.json({ place });
      } catch (err) {
        if (err instanceof PlaceError) return c.json({ error: err.code, message: err.message }, PLACE_ERROR_STATUS[err.code]);
        throw err;
      }
    };

  const placePath = "/api/campaigns/:campaignId/place";
  app.put(placePath, asPlaceDm(DescribePlaceSchema, ({ campaignId, body }) => describePlace(svc, campaignId, body)));
  app.post(`${placePath}/draft`, asPlaceDm(null, ({ campaignId }) => draftMoments(svc, campaignId)));
  app.post(`${placePath}/open`, asPlaceDm(null, ({ campaignId, dmDid }) => openPlace(svc, { campaignId, dmDid })));
  app.post(`${placePath}/moments`, asPlaceDm(AddMomentSchema, ({ campaignId, body }) => addMoment(svc, campaignId, body)));
  app.put(`${placePath}/moments/:momentId`, asPlaceDm(ChangeMomentSchema, ({ campaignId, momentId, body }) => changeMoment(svc, campaignId, momentId, body)));
  app.delete(`${placePath}/moments/:momentId`, asPlaceDm(null, ({ campaignId, momentId }) => removeMoment(svc, campaignId, momentId)));
  app.post(`${placePath}/moments/:momentId/swap`, asPlaceDm(null, ({ campaignId, momentId }) => swapMoment(svc, campaignId, momentId)));

  // --- Step 2: Ingest replies into derived signal -----------------------------
  app.post("/api/campaigns/:campaignId/sync", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId, { dmOnly: true });
    if (access instanceof Response) return access;

    const result = await syncCampaignReplies(svc, { campaignId });
    return c.json(result);
  });

  app.post("/api/campaigns/:campaignId/characters/:characterId/ingest", async (c) => {
    const campaignId = c.req.param("campaignId");
    const characterId = c.req.param("characterId");
    const access = await requireCampaignMember(c, svc, campaignId);
    if (access instanceof Response) return access;

    const seated = await tableCharacterIds(svc, campaignId);
    if (!seated.has(characterId)) {
      return c.json({ error: "not_found", message: `Character ${characterId} is not in this campaign.` }, 404);
    }

    const profile = await svc.store.getCharacter(characterId);
    const isOwner = profile?.player ? profile.player === access.player.did : characterId === access.player.did;
    if (access.role !== "dm" && !isOwner) {
      return c.json({ error: "forbidden", message: "Only the DM or the character's player can ingest replies." }, 403);
    }

    const raw = await c.req.json().catch(() => null);
    const parsed = IngestRepliesSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    }

    await ingestReplies(svc, {
      campaignId,
      characterId,
      antiphonyPromptUri: parsed.data.antiphonyPromptUri,
      intent: parsed.data.intent,
    });
    return c.body(null, 204);
  });

  // --- Step 2b: Player sends an audio reply to a prompt -----------------------
  app.post("/api/campaigns/:campaignId/characters/:characterId/reply", audioBodyLimit, async (c) => {
    const campaignId = c.req.param("campaignId");
    const characterId = c.req.param("characterId");

    const access = await requireCampaignMember(c, svc, campaignId);
    if (access instanceof Response) return access;

    const seated = await tableCharacterIds(svc, campaignId);
    if (!seated.has(characterId)) {
      return c.json({ error: "not_found", message: `Character ${characterId} is not in this campaign.` }, 404);
    }

    const profile = await svc.store.getCharacter(characterId);
    const isOwner = profile?.player ? profile.player === access.player.did : characterId === access.player.did;
    if (!isOwner) {
      return c.json({ error: "forbidden", message: "That character belongs to another player." }, 403);
    }

    const contentType = c.req.header("content-type") || "";
    let audioBlob: Blob | null = null;
    let promptUri: string;
    let intent: PromptIntent;
    let text: string | undefined;

    if (contentType.includes("multipart/form-data")) {
      const form = await c.req.formData();
      const file = form.get("audio");
      if (file instanceof Blob) {
        audioBlob = file;
      }
      const rawPromptUri = form.get("promptUri");
      const rawIntent = form.get("intent");
      const rawText = form.get("text");
      const parsed = ReplyFieldsSchema.safeParse({
        promptUri: typeof rawPromptUri === "string" ? rawPromptUri : "",
        intent: typeof rawIntent === "string" && rawIntent ? rawIntent : undefined,
        text: typeof rawText === "string" && rawText ? rawText : undefined,
      });
      if (!parsed.success) {
        return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
      }
      promptUri = parsed.data.promptUri;
      intent = parsed.data.intent;
      text = parsed.data.text;
    } else {
      const raw = await c.req.json().catch(() => null);
      const parsed = ReplyJsonSchema.safeParse(raw);
      if (!parsed.success) {
        return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
      }
      promptUri = parsed.data.promptUri;
      intent = parsed.data.intent;
      text = parsed.data.text;
      const buffer = Buffer.from(parsed.data.audioBase64, "base64");
      audioBlob = new Blob([buffer], { type: parsed.data.mimeType || "audio/webm" });
    }

    if (!audioBlob) {
      return c.json({ error: "validation_failed", message: "audio file is required" }, 400);
    }
    const audioErr = validateAudioBlob(audioBlob);
    if (audioErr) {
      const status = audioBlob.size > MAX_AUDIO_UPLOAD_BYTES ? 413 : 400;
      return c.json({ error: status === 413 ? "payload_too_large" : "validation_failed", message: audioErr }, status);
    }

    // The reply seals the prompt's CID, and Antiphony refuses a wrong one: take
    // it from the prompt as this campaign published it, never from the client.
    const prompt = (await svc.store.listPrompts(campaignId)).find((p) => p.antiphonyPromptUri === promptUri);
    // A question whispered to someone else doesn't exist for this player.
    if (!prompt?.antiphonyPromptCid || (prompt.whisperTo && prompt.whisperTo !== access.player.did)) {
      return c.json({ error: "not_found", message: "No published prompt with that promptUri in this campaign." }, 404);
    }

    // Post to Antiphony via gateway
    const replyUri = await svc.antiphony.createReply({
      promptUri: promptUri,
      promptCid: prompt.antiphonyPromptCid,
      space: prompt.whisperTo ? whisperSpace(campaignId, access.player.did as `did:${string}`) : campaignSpace(campaignId),
      audioBlob,
      actingDid: access.player.did as `did:${string}`,
      // A player's reply is their own record at the table.
      spaceAuthor: "actor",
      ...(text ? { text } : {}),
    });

    // Ingest into character signal. The answer is already saved, so a failure here
    // must not read as "not sent" and have the player record it again: the DM's
    // next sync ingests the same reply.
    try {
      await ingestReplies(svc, {
        campaignId,
        characterId,
        antiphonyPromptUri: promptUri,
        intent,
      });
    } catch (err) {
      await reportFailure(svc, "reading", replyUri, err);
    }

    return c.json({ success: true, replyUri }, 201);
  });

  // --- Secrets: a player tells the DM something nobody asked about -----------
  app.get("/api/campaigns/:campaignId/secrets", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId);
    if (access instanceof Response) return access;

    const secrets = await listSecrets(svc, { campaignId, reader: { did: access.player.did, isDm: access.role === "dm" } });
    // Signed, short-lived links to private recordings.
    c.header("cache-control", "no-store");
    return c.json({ secrets });
  });

  app.post("/api/campaigns/:campaignId/secrets", audioBodyLimit, async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId);
    if (access instanceof Response) return access;
    if (access.role === "dm") {
      return c.json({ error: "forbidden", message: "Secrets go to the DM, and that's you." }, 403);
    }

    const audio = (await c.req.formData().catch(() => null))?.get("audio");
    if (!(audio instanceof Blob)) {
      return c.json({ error: "validation_failed", message: "audio file is required" }, 400);
    }
    const audioErr = validateAudioBlob(audio);
    if (audioErr) {
      const status = audio.size > MAX_AUDIO_UPLOAD_BYTES ? 413 : 400;
      return c.json({ error: status === 413 ? "payload_too_large" : "validation_failed", message: audioErr }, status);
    }
    const replyUri = await tellSecret(svc, { campaignId, did: access.player.did as `did:${string}`, audio });
    return c.json({ replyUri }, 201);
  });

  // --- Step 3: Readiness gate query ------------------------------------------
  app.get("/api/campaigns/:campaignId/readiness", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId);
    if (access instanceof Response) return access;

    const characterIds = c.req.queries("character") ?? [];
    try {
      const readiness = await checkReadiness(svc, { campaignId, characterIds });
      return c.json(readiness);
    } catch (err) {
      if (err instanceof SeatError) return c.json({ error: err.code, message: err.message }, SEAT_ERROR_STATUS[err.code]);
      throw err;
    }
  });

  // --- Step 4: Script-first chapters, dry-run plan, edit & audio render -----
  app.post("/api/campaigns/:campaignId/chapters", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId, { dmOnly: true });
    if (access instanceof Response) return access;

    const raw = await c.req.json().catch(() => null);
    const parsed = GenerateChapterSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    }

    try {
      const common = {
        campaignId,
        characterIds: parsed.data.characterIds,
        ...(parsed.data.directorNote ? { directorNote: parsed.data.directorNote } : {}),
        ...(parsed.data.thresholds ? { thresholds: parsed.data.thresholds } : {}),
        ...(parsed.data.visibility ? { visibility: parsed.data.visibility } : {}),
        ...(parsed.data.promptUris ? { promptUris: parsed.data.promptUris } : {}),
      };
      const result =
        parsed.data.mode === "script_only"
          ? await draftChapterScript(svc, common)
          : await generateChapter(svc, common);
      return c.json(result, 201);
    } catch (err) {
      if (err instanceof SeatError) {
        return c.json({ error: err.code, message: err.message }, SEAT_ERROR_STATUS[err.code]);
      }
      if (err instanceof NotReadyError) {
        return c.json({ error: "not_ready", blocking: err.blocking }, 409);
      }
      throw err;
    }
  });

  app.get("/api/campaigns/:campaignId/chapters/:chapterId/plan", async (c) => {
    const campaignId = c.req.param("campaignId");
    const chapterId = c.req.param("chapterId");
    const access = await requireCampaignMember(c, svc, campaignId, { dmOnly: true });
    if (access instanceof Response) return access;

    try {
      const result = await planChapterRender(svc, { campaignId, chapterId });
      return c.json(result);
    } catch (err) {
      if (err instanceof ChapterError) {
        return c.json({ error: err.code, message: err.message }, CHAPTER_ERROR_STATUS[err.code]);
      }
      throw err;
    }
  });

  app.put("/api/campaigns/:campaignId/chapters/:chapterId/script", async (c) => {
    const campaignId = c.req.param("campaignId");
    const chapterId = c.req.param("chapterId");
    const access = await requireCampaignMember(c, svc, campaignId, { dmOnly: true });
    if (access instanceof Response) return access;

    const raw = await c.req.json().catch(() => null);
    const parsed = UpdateChapterScriptSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    }

    try {
      const result = await updateChapterScript(svc, {
        campaignId,
        chapterId,
        ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
        ...(parsed.data.script !== undefined ? { script: parsed.data.script } : {}),
        ...(parsed.data.visibility !== undefined ? { visibility: parsed.data.visibility } : {}),
      });
      return c.json(result);
    } catch (err) {
      if (err instanceof ChapterError) {
        return c.json({ error: err.code, message: err.message }, CHAPTER_ERROR_STATUS[err.code]);
      }
      throw err;
    }
  });

  app.post("/api/campaigns/:campaignId/chapters/:chapterId/render", async (c) => {
    const campaignId = c.req.param("campaignId");
    const chapterId = c.req.param("chapterId");
    const access = await requireCampaignMember(c, svc, campaignId, { dmOnly: true });
    if (access instanceof Response) return access;

    const raw = await c.req.json().catch(() => ({}));
    const parsed = RenderChapterSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    }

    try {
      const result = await renderChapterAudio(svc, {
        campaignId,
        chapterId,
        ...(parsed.data.characterIds ? { characterIds: parsed.data.characterIds } : {}),
        ...(parsed.data.visibility !== undefined ? { visibility: parsed.data.visibility } : {}),
        ...(parsed.data.publishToAntiphony !== undefined
          ? { publishToAntiphony: parsed.data.publishToAntiphony }
          : {}),
      });
      return c.json(result);
    } catch (err) {
      if (err instanceof ChapterError) {
        return c.json({ error: err.code, message: err.message }, CHAPTER_ERROR_STATUS[err.code]);
      }
      throw err;
    }
  });

  app.get("/api/campaigns/:campaignId/chapters/:chapterId/audio", async (c) => {
    const campaignId = c.req.param("campaignId");
    const chapterId = c.req.param("chapterId");
    const access = await requireCampaignMember(c, svc, campaignId);
    if (access instanceof Response) return access;

    if (access.role !== "dm") {
      const chapters = await svc.store.listChapters(campaignId);
      const chapter = chapters.find((ch) => `chapter.${campaignId}.${ch.index}` === chapterId);
      if (!chapter || chapter.visibility === "dm_draft" || chapter.status === "script_ready") {
        return c.json({ error: "not_found", message: "Chapter audio not found." }, 404);
      }
    }

    if (svc.audioStorage) {
      const audio = await svc.audioStorage.get(chapterAudioKey(campaignId, chapterId));
      if (audio) {
        const body = audio.body instanceof Uint8Array ? audio.body.slice().buffer : audio.body;
        return new Response(body, {
          status: 200,
          headers: {
            "content-type": audio.contentType,
            "cache-control": "private, max-age=3600",
          },
        });
      }
    }
    const chapters = await svc.store.listChapters(campaignId);
    const chapter = chapters.find((ch) => `chapter.${campaignId}.${ch.index}` === chapterId);
    if (chapter?.antiphonyPostUri) {
      const signed = await svc.antiphony.playbackUrl(chapter.antiphonyPostUri);
      if (signed) {
        return c.redirect(signed, 302);
      }
    }
    return c.json({ error: "not_found", message: "Chapter audio not found." }, 404);
  });

  // --- Character creation: session zero (docs/character-creation.md) ---------
  // Every route acts as the signed-in player, on their own creations only.

  const asPlayer =
    (handler: (c: Context, did: `did:${string}`) => Promise<Response>) =>
    async (c: Context): Promise<Response> => {
      const player = await resolvePlayer(c, svc);
      if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
      try {
        return await handler(c, player.did as `did:${string}`);
      } catch (err) {
        if (err instanceof CreationError) {
          return c.json({ error: err.code, message: err.message }, CREATION_ERROR_STATUS[err.code]);
        }
        await reportFailure(svc, "creation", c.req.path, err);
        throw err;
      }
    };

  const parseBody = async <T>(c: Context, schema: z.ZodType<T>) => schema.safeParse(await c.req.json().catch(() => null));

  app.get("/api/creations", asPlayer(async (c, did) => c.json({ creations: await listCreations(svc, { did }) })));

  app.post("/api/creations", asPlayer(async (c, did) => c.json(await startCreation(svc, { did }), 201)));

  app.get("/api/creations/:id", asPlayer(async (c, did) => c.json(await getCreation(svc, { id: c.req.param("id")!, did }))));

  // The answer to the current prompt: multipart `audio` (and optional `text`), or JSON { text } as the typed fallback.
  app.post(
    "/api/creations/:id/answer",
    audioBodyLimit,
    asPlayer(async (c, did) => {
      let audio: Blob | undefined;
      let text: string | undefined;
      if ((c.req.header("content-type") || "").includes("multipart/form-data")) {
        const form = await c.req.formData();
        const file = form.get("audio");
        if (file instanceof Blob) audio = file;
        const rawText = form.get("text");
        if (typeof rawText === "string" && rawText) text = rawText;
      } else {
        const body = (await c.req.json().catch(() => null)) as { text?: unknown } | null;
        if (typeof body?.text === "string") text = body.text;
      }
      if (text && text.length > 5000) {
        return c.json({ error: "validation_failed", message: "text answer exceeds 5000 characters" }, 400);
      }
      if (audio) {
        const audioErr = validateAudioBlob(audio);
        if (audioErr) {
          const status = audio.size > MAX_AUDIO_UPLOAD_BYTES ? 413 : 400;
          return c.json({ error: status === 413 ? "payload_too_large" : "validation_failed", message: audioErr }, status);
        }
      }
      return c.json(await answerCreation(svc, { id: c.req.param("id")!, did, ...(audio ? { audio } : {}), ...(text ? { text } : {}) }));
    }),
  );

  // A fresh link to hear the narrator ask question `turn`. Signed and short-lived: play it, don't keep it.
  app.get(
    "/api/creations/:id/turns/:turn/audio",
    asPlayer(async (c, did) => {
      const turn = Number(c.req.param("turn"));
      if (!Number.isInteger(turn) || turn < 0) return c.json({ error: "validation_failed", message: "turn must be an index" }, 400);
      const url = await questionAudio(svc, { id: c.req.param("id")!, did, turn });
      return url ? c.json({ url }) : c.json({ error: "not_found", message: "that question has no audio" }, 404);
    }),
  );

  // Move on without the player: picks up a transcript Antiphony finished, or retries a failed step.
  app.post("/api/creations/:id/advance", asPlayer(async (c, did) => c.json(await advanceCreation(svc, { id: c.req.param("id")!, did }))));

  app.post(
    "/api/creations/:id/pick",
    asPlayer(async (c, did) => {
      const parsed = await parseBody(c, PickAttributeSchema);
      if (!parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
      return c.json(await pickAttribute(svc, { id: c.req.param("id")!, did, ...parsed.data }));
    }),
  );

  app.post(
    "/api/creations/:id/name",
    asPlayer(async (c, did) => {
      const parsed = await parseBody(c, ConfirmNameSchema);
      if (!parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
      return c.json(await confirmName(svc, { id: c.req.param("id")!, did, name: parsed.data.name }));
    }),
  );

  app.post("/api/creations/:id/propose", asPlayer(async (c, did) => c.json(await proposeCharacter(svc, { id: c.req.param("id")!, did }))));

  app.post(
    "/api/creations/:id/revise",
    asPlayer(async (c, did) => {
      const parsed = await parseBody(c, ReviseLineSchema);
      if (!parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
      return c.json(await reviseLine(svc, { id: c.req.param("id")!, did, line: parsed.data.line }));
    }),
  );

  app.post(
    "/api/creations/:id/confirm",
    asPlayer(async (c, did) => {
      const parsed = await parseBody(c, ConfirmCharacterSchema);
      if (!parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
      return c.json(await confirmCharacter(svc, { id: c.req.param("id")!, did, ...parsed.data }), 201);
    }),
  );

  // --- Step 5: Suggest prompts -----------------------------------------------
  app.get("/api/campaigns/:campaignId/suggested-prompts", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId);
    if (access instanceof Response) return access;

    const characterIds = c.req.queries("character") ?? [];
    const storyParam = c.req.query("story");
    const includeStory = access.role === "dm" && (storyParam === "true" || storyParam === "1");
    try {
      const suggestions = await suggestPrompts(svc, { campaignId, characterIds, includeStory });
      return c.json({ suggestions });
    } catch (err) {
      if (err instanceof SeatError) return c.json({ error: err.code, message: err.message }, SEAT_ERROR_STATUS[err.code]);
      throw err;
    }
  });

  return app;
}

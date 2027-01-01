import {
  type Campaign,
  CampaignDetail,
  campaignSpace,
  CampaignsResponse,
  CampaignSummary,
  ChatsResponse,
  DeletedCampaignDetail,
  DeletingPreview,
  Did,
  goneForGoodAt,
  InvitePreview,
  InviteResponse,
  JoinResponse,
  LeavingPreview,
  ReadinessPreset,
  RulesResponse,
} from "@bardcast/domain";
import type { Context, Hono } from "hono";
import { z } from "zod";
import type { CoreServices, DeletedCampaign } from "../ports/index.js";
import { AccountError, accessChanged, campaignRole, changed, chaptersToSave, chatsOf, deletedDetail, deleteMine, isGoneForGood, previewDeleting, joinChatOf, leaveCampaign, LeavingError, mayHost, openCampaignSpace, partyOf, deleteCampaign, previewLeaving, restoreCampaign, SeatError, startChatFor, takeSeat } from "../use-cases/index.js";
import { sendChapterAudio } from "./chapters.js";
import { respond } from "./respond.js";
import { afterAnswering, refuseNonHost, requireCampaignMember, SEAT_ERROR_STATUS, resolvePlayer, seeItThrough } from "./shared.js";

const CreateCampaignSchema = z.object({
  title: z.string().min(1).max(200),
  premise: z.string().max(5000).optional(),
  calendar: z.string().max(80).optional(),
  groupDid: Did.optional(),
});

const CampaignRulesSchema = z.object({ readiness: ReadinessPreset.optional() });

const JoinCampaignSchema = z.object({
  code: z.string().min(1).max(64),
  /** The character to bring. Without it the player joins the party and picks one later. */
  characterId: z.string().min(1).max(128).optional(),
});

const TakeSeatSchema = z.object({ characterId: z.string().min(1).max(128) });

const LeaveSchema = z.object({ deleteRecordings: z.boolean().optional() });

const LEAVING_STATUS = { not_found: 404, conflict: 409 } as const;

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

/** Campaigns: making and running one, invites, joining, and taking a seat. */
export function campaignsRoutes(app: Hono, svc: CoreServices): void {
  // Whatever anyone does in a campaign, whoever has it open sees it. Listening to a chapter is nobody else's business.
  app.use("/api/campaigns/:campaignId/*", async (c, next) => {
    await next();
    if (c.req.method !== "GET" && c.res.ok && !c.req.path.endsWith("/heard")) afterAnswering(c, changed(svc, c.req.param("campaignId")));
  });

  // Whether they may watch it. worker.ts asks before it opens the socket (ports/live.ts).
  app.get("/api/campaigns/:campaignId/live", async (c) => {
    const access = await requireCampaignMember(c, svc, c.req.param("campaignId"));
    return access instanceof Response ? access : c.body(null, 204);
  });

  // List campaigns the signed-in player is a space member of (DM or party).
  app.get("/api/campaigns", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) {
      return c.json({ error: "unauthorized", message: "Sign-in required to list campaigns." }, 401);
    }
    const [campaigns, gone, hosting] = await Promise.all([svc.store.listCampaigns({ did: player.did }), svc.store.listDeletedCampaigns(player.did), mayHost(svc, player.did)]);
    const deleted = gone.filter((d) => !isGoneForGood(svc, d)).map(({ id, campaign, deletedAt }) => ({ id, title: campaign.title, goneAt: goneForGoodAt(deletedAt), isDm: campaign.dm === player.did }));
    return respond(c, CampaignsResponse, { campaigns, ...(deleted.length > 0 ? { deleted } : {}), mayHost: hosting });
  });

  // The chats they're in, each with its campaigns (docs/chats.md). No screen asks yet.
  app.get("/api/chats", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    return respond(c, ChatsResponse, { chats: await chatsOf(svc, player.did) });
  });

  // Create a new campaign (creator becomes DM) and provision its AT-Protocol space.
  app.post("/api/campaigns", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) {
      return c.json({ error: "unauthorized", message: "Sign-in required to create a campaign." }, 401);
    }
    const refused = await refuseNonHost(c, svc, player);
    if (refused) return refused;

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
    await openCampaignSpace(svc, id);
    await startChatFor(svc, id, campaign);
    return respond(c, CampaignSummary, { id, campaign: (await svc.store.getCampaign(id)) ?? campaign }, 201);
  });

  // The DM's choices about how the campaign runs. A field left out stays as it was.
  app.put("/api/campaigns/:campaignId/rules", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId, { dmOnly: true });
    if (access instanceof Response) return access;
    const parsed = CampaignRulesSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    const campaign: Campaign = { ...access.campaign, ...(parsed.data.readiness ? { readiness: parsed.data.readiness } : {}) };
    await svc.store.putCampaign(campaignId, campaign);
    return respond(c, RulesResponse, { campaign });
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
    const members = await partyOf(svc, campaignId);
    const { dm } = access.campaign;
    const handles = await svc.store.getHandles([dm, ...members.map((m) => m.player)]);
    // Signing in is the only time a handle is known, and only its owner's: keep it here for the rest to see.
    const me = access.player;
    if (me.handle && handles.get(me.did) !== me.handle) handles.set(me.did, await svc.store.keepHandle(me.did, me.handle, me.createdAt));
    const shown = (did: string) => handles.get(did);
    const party = await Promise.all(
      members.map(async ({ player, id, profile }) => ({
        player,
        handle: shown(player),
        id,
        profile,
        imprint: await svc.store.getSealImprint(player),
      })),
    );

    return respond(c, CampaignDetail, { id: campaignId, campaign: access.campaign, chapters, party, dmHandle: shown(dm), dmImprint, heardThrough });
  });

  // Delete a campaign. It's hidden from everyone at once, and the DM can bring it back (use-cases/deleting.ts).
  app.delete("/api/campaigns/:campaignId", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId, { dmOnly: true });
    if (access instanceof Response) return access;
    await seeItThrough(c, deleteCampaign(svc, campaignId, access.campaign));
    return c.body(null, 204);
  });

  app.get("/api/campaigns/:campaignId/deleting", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId, { dmOnly: true });
    if (access instanceof Response) return access;
    return respond(c, DeletingPreview, await previewDeleting(svc, campaignId, access.campaign));
  });

  // Whoever was in a deleted campaign. Nobody else is told it was ever there.
  const wasIn = async (c: Context): Promise<{ gone: DeletedCampaign; did: string } | Response> => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    const gone = await svc.store.getDeletedCampaign(c.req.param("campaignId")!);
    if (!gone || isGoneForGood(svc, gone) || !campaignRole(gone.campaign, player.did)) return c.json({ error: "not_found", message: "There's no deleted campaign of yours there." }, 404);
    return { gone, did: player.did };
  };

  app.post("/api/campaigns/:campaignId/restore", async (c) => {
    const who = await wasIn(c);
    if (who instanceof Response) return who;
    if (who.gone.campaign.dm !== who.did) return c.json({ error: "forbidden", message: "Only the DM can bring a campaign back." }, 403);
    await seeItThrough(c, restoreCampaign(svc, who.gone.id, who.gone.campaign));
    return c.body(null, 204);
  });

  // What they can still save from it, or have deleted from their own account.
  app.get("/api/campaigns/:campaignId/deleted", async (c) => {
    const who = await wasIn(c);
    return who instanceof Response ? who : respond(c, DeletedCampaignDetail, await deletedDetail(svc, who.gone, who.did));
  });

  app.get("/api/campaigns/:campaignId/deleted/chapters/:chapterId/audio", async (c) => {
    const who = await wasIn(c);
    if (who instanceof Response) return who;
    const { gone, did } = who;
    const chapter = (await chaptersToSave(svc, gone, did)).find((ch) => `chapter.${gone.id}.${ch.index}` === c.req.param("chapterId"));
    if (!chapter) return c.json({ error: "not_found", message: "Chapter audio not found." }, 404);
    return sendChapterAudio(c, svc, gone.id, chapter, `${gone.campaign.title}, chapter ${chapter.index}: ${chapter.title}.mp3`);
  });

  app.delete("/api/campaigns/:campaignId/deleted/mine", async (c) => {
    const who = await wasIn(c);
    if (who instanceof Response) return who;
    return leaving(c, async () => {
      await seeItThrough(c, deleteMine(svc, who.gone, who.did));
      return c.body(null, 204);
    });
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

  // Generate an invite code for a campaign
  app.post("/api/campaigns/:campaignId/invites", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId, { dmOnly: true });
    if (access instanceof Response) return access;

    const code = mintInviteCode();
    await svc.store.createInvite(code, campaignId, access.player.did, svc.clock().toISOString());
    return respond(c, InviteResponse, { code, campaignId }, 201);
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
        afterAnswering(c, changed(svc, invite.campaignId));
        return respond(c, JoinResponse, {
          campaignId: invite.campaignId,
          campaign: (await svc.store.getCampaign(invite.campaignId)) ?? campaign,
          characterId: seated.characterId,
        });
      } catch (err) {
        if (err instanceof SeatError) return c.json({ error: err.code, message: err.message }, SEAT_ERROR_STATUS[err.code]);
        throw err;
      }
    }

    const playerUri = `at://${player.did}` as const;
    if (!campaign.party.includes(playerUri)) {
      await joinChatOf(svc, { campaignId: invite.campaignId, campaign, did: player.did });
      campaign.party.push(playerUri);
      await svc.store.putCampaign(invite.campaignId, campaign);
      await accessChanged(svc, invite.campaignId);
    }

    afterAnswering(c, changed(svc, invite.campaignId));
    return respond(c, JoinResponse, { campaignId: invite.campaignId, campaign });
  });

  // What an invite leads to, so a player can choose who to bring before joining.
  app.get("/api/invites/:code", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    const invite = await svc.store.getInvite(c.req.param("code").trim().toUpperCase());
    const campaign = invite && !isInviteExpired(invite, svc.clock().getTime()) ? await svc.store.getCampaign(invite.campaignId) : null;
    if (!invite || !campaign) return c.json({ error: "invalid_invite", message: "Invite code not found or expired." }, 404);
    return respond(c, InvitePreview, {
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

  // A player leaves, or the DM takes one out. Whoever it is, first what would go.
  const mayTakeOut = async (c: Context) => {
    const campaignId = c.req.param("campaignId")!;
    const did = Did.safeParse(c.req.param("did"));
    const access = await requireCampaignMember(c, svc, campaignId);
    if (access instanceof Response) return access;
    if (!did.success || (access.role !== "dm" && access.player.did !== did.data)) {
      return c.json({ error: "forbidden", message: "Only the DM can take somebody else out." }, 403);
    }
    return { campaignId, campaign: access.campaign, did: did.data as `did:${string}`, by: access.role === "dm" ? ("dm" as const) : ("player" as const) };
  };
  const leaving = async (c: Context, work: () => Promise<Response>): Promise<Response> => {
    try {
      return await work();
    } catch (err) {
      if (err instanceof AccountError) return c.json({ error: "conflict", message: err.message }, 409);
      if (err instanceof LeavingError) return c.json({ error: err.code, message: err.message }, LEAVING_STATUS[err.code]);
      throw err;
    }
  };

  app.get("/api/campaigns/:campaignId/players/:did/leaving", async (c) => {
    const who = await mayTakeOut(c);
    if (who instanceof Response) return who;
    return leaving(c, async () => respond(c, LeavingPreview, await previewLeaving(svc, who)));
  });

  app.post("/api/campaigns/:campaignId/players/:did/leave", async (c) => {
    const who = await mayTakeOut(c);
    if (who instanceof Response) return who;
    const parsed = LeaveSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    return leaving(c, async () => {
      await seeItThrough(c, leaveCampaign(svc, { campaignId: who.campaignId, did: who.did, by: who.by, deleteRecordings: parsed.data.deleteRecordings === true }));
      return c.body(null, 204);
    });
  });
}

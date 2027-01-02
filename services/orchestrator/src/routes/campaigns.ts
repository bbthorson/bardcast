import {
  CampaignDetail,
  CampaignsResponse,
  CampaignSummary,
  DeletedCampaignDetail,
  DeletingPreview,
  Did,
  goneForGoodAt,
  AtTheFire,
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
import {
  acceptInvite,
  campaignRole,
  changeCampaign,
  changed,
  chaptersToSave,
  chatFor,
  chatOfCampaign,
  deleteCampaign,
  deletedDetail,
  deleteMine,
  endCampaign,
  isGoneForGood,
  joinFromChat,
  leaveCampaign,
  letBackIn,
  fireFor,
  hasSpoken,
  hearLine,
  makeInvite,
  mayHost,
  openInvite,
  partyOf,
  previewDeleting,
  previewLeaving,
  reopenCampaign,
  restingFor,
  restoreCampaign,
  roadChanged,
  startCampaign,
  takenOut,
  takeSeat,
  withoutRemoved,
} from "../use-cases/index.js";
import { sendChapterAudio } from "./chapters.js";
import { respond } from "./respond.js";
import { afterAnswering, LeaveSchema, notAHost, passOn, refusal, requireCampaignMember, resolvePlayer, seeItThrough } from "./shared.js";

const CreateCampaignSchema = z.object({
  title: z.string().min(1).max(200),
  premise: z.string().max(5000).optional(),
  calendar: z.string().max(80).optional(),
  groupDid: Did.optional(),
  /** A chat of theirs to start it in. Without one it gets a chat of its own. */
  chatId: z.string().min(1).max(128).optional(),
});

const CampaignRulesSchema = z.object({ readiness: ReadinessPreset.optional() });

const JoinCampaignSchema = z.object({
  code: z.string().min(1).max(64),
  /** The character to bring. Without it the player joins the party and picks one later. */
  characterId: z.string().min(1).max(128).optional(),
});

const TakeSeatSchema = z.object({ characterId: z.string().min(1).max(128) });

const EndedSchema = z.object({ ended: z.boolean() });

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
    return respond(c, CampaignsResponse, { campaigns: campaigns.filter((t) => !t.campaign.road).map(({ id, campaign }) => ({ id, campaign: withoutRemoved(campaign) })), ...(deleted.length > 0 ? { deleted } : {}), mayHost: hosting });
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

    const { title, premise, calendar, groupDid, chatId } = parsed.data;
    try {
      const made = await startCampaign(svc, {
        did: player.did as `did:${string}`,
        ...(chatId ? { chatId } : {}),
        fields: { title, ...(premise ? { premise } : {}), ...(calendar ? { calendar } : {}), ...(groupDid ? { groupDid } : {}) },
      });
      if (!made) return notAHost(c);
      afterAnswering(c, roadChanged(svc, made.id));
      return respond(c, CampaignSummary, made, 201);
    } catch (err) {
      return refusal(c, err);
    }
  });

  // The DM's choices about how the campaign runs. A field left out stays as it was.
  app.put("/api/campaigns/:campaignId/rules", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId, { dmOnly: true });
    if (access instanceof Response) return access;
    const parsed = CampaignRulesSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    const { readiness } = parsed.data;
    const campaign = (await changeCampaign(svc, campaignId, (now) => ({ ...now, ...(readiness ? { readiness } : {}) }))) ?? access.campaign;
    return respond(c, RulesResponse, { campaign: withoutRemoved(campaign) });
  });

  // Get campaign details, party, and chapters (space members only)
  app.get("/api/campaigns/:campaignId", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId);
    if (access instanceof Response) return access;

    const [allChapters, heardThrough, dmImprint, chat, removed, instead] = await Promise.all([
      svc.store.listChapters(campaignId),
      svc.store.getHeard(campaignId, access.player.did),
      svc.store.getSealImprint(access.campaign.dm),
      chatOfCampaign(svc, campaignId, access.campaign, access.player.did),
      access.role === "dm" ? takenOut(svc, campaignId, access.campaign) : [],
      access.campaign.road ? restingFor(svc, campaignId) : null,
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
    const mine = members.find((m) => m.player === me.did);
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

    return respond(c, CampaignDetail, {
      id: campaignId,
      campaign: withoutRemoved(access.campaign),
      chapters,
      party,
      dmHandle: shown(dm),
      dmImprint,
      heardThrough,
      ...(mine ? { spoken: await hasSpoken(svc, campaignId, mine) } : {}),
      ...(chat ? { chat } : {}),
      ...(access.campaign.road ? { road: instead ? { resting: { id: instead.id, title: instead.campaign.title, mine: campaignRole(instead.campaign, me.did) !== null } } : {} } : {}),
      ...(removed.length > 0 ? { removed } : {}),
    });
  });

  // Delete a campaign. It's hidden from everyone at once, and the DM can bring it back (use-cases/deleting.ts).
  app.delete("/api/campaigns/:campaignId", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId, { dmOnly: true, evenIfEnded: true });
    if (access instanceof Response) return access;
    await seeItThrough(c, deleteCampaign(svc, campaignId, access.campaign));
    afterAnswering(c, roadChanged(svc, campaignId));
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
    afterAnswering(c, roadChanged(svc, who.gone.id));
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
    const access = await requireCampaignMember(c, svc, campaignId, { evenIfEnded: true });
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

  // End it, or open it again. Everyone in it can go on listening either way.
  app.put("/api/campaigns/:campaignId/ended", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId, { dmOnly: true, evenIfEnded: true });
    if (access instanceof Response) return access;
    const parsed = EndedSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    try {
      await (parsed.data.ended ? endCampaign : reopenCampaign)(svc, campaignId);
      afterAnswering(c, roadChanged(svc, campaignId));
      return c.body(null, 204);
    } catch (err) {
      return refusal(c, err);
    }
  });

  // An invite to the chat a campaign is in, for a DM who's its admin.
  app.post("/api/campaigns/:campaignId/invites", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId, { dmOnly: true });
    if (access instanceof Response) return access;

    const code = await makeInvite(svc, await chatFor(svc, campaignId, access.campaign), access.player.did);
    if (!code) return c.json({ error: "forbidden", message: "Only the group's admin can invite people." }, 403);
    return respond(c, InviteResponse, { code }, 201);
  });

  // Join a chat with an invite, and the campaign running there if there's just one.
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

    try {
      const { code, characterId } = parsed.data;
      const joined = await acceptInvite(svc, { code, did: player.did as `did:${string}`, ...(characterId ? { characterId } : {}) });
      if (!joined) return c.json({ error: "invalid_invite", message: "Invite code not found or expired." }, 404);
      const { chatId, joins } = joined;
      if (joins) afterAnswering(c, changed(svc, joins.campaignId));
      return respond(c, JoinResponse, {
        chatId,
        ...(joins ? { campaignId: joins.campaignId, campaign: withoutRemoved((await svc.store.getCampaign(joins.campaignId)) ?? joins.campaign) } : {}),
        ...(joined.characterId ? { characterId: joined.characterId } : {}),
      });
    } catch (err) {
      return refusal(c, err);
    }
  });

  // Join one from the chat it's in. To anyone who isn't in that, it's any other campaign they can't see.
  app.post("/api/campaigns/:campaignId/join", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    const parsed = TakeSeatSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    const campaignId = c.req.param("campaignId");
    try {
      const campaign = await svc.store.getCampaign(campaignId);
      const joined = campaign && (await joinFromChat(svc, { campaignId, did: player.did as `did:${string}`, characterId: parsed.data.characterId }));
      if (!joined) return c.json({ error: "not_found", message: "That campaign isn't there, or you're not in its group." }, 404);
      afterAnswering(c, changed(svc, campaignId));
      return respond(c, JoinResponse, { ...joined, campaignId });
    } catch (err) {
      return refusal(c, err);
    }
  });

  // What an invite shows before signing in. The only thing here anybody at all can read: the Worker limits how often (worker.ts).
  app.get("/api/invites/:code/fire", async (c) => {
    const fire = await fireFor(svc, c.req.param("code"));
    if (!fire) return c.json({ error: "invalid_invite", message: "Invite code not found or expired." }, 404);
    c.header("Cache-Control", "no-store");
    return respond(c, AtTheFire, fire);
  });

  // A line left there. By the code every time, so it stops when the invite does.
  app.get("/api/invites/:code/fire/:line", async (c) => passOn(c, await hearLine(svc, c.req.param("code"), c.req.param("line"), c.req.header("range"))));

  // What an invite leads to, so a player can choose who to bring before joining.
  app.get("/api/invites/:code", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    const invite = await openInvite(svc, c.req.param("code"), player.did);
    if (!invite) return c.json({ error: "invalid_invite", message: "Invite code not found or expired." }, 404);
    const { chat, joins } = invite;
    if (!joins) return respond(c, InvitePreview, { chatId: chat.id, title: chat.name });
    const { campaignId, campaign } = joins;
    return respond(c, InvitePreview, {
      chatId: chat.id,
      campaignId,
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
      const seated = await takeSeat(svc, { campaignId, did: player.did as `did:${string}`, characterId: parsed.data.characterId });
      afterAnswering(c, changed(svc, campaignId));
      return c.json(seated, 201);
    } catch (err) {
      return refusal(c, err);
    }
  });

  // A player leaves, or the DM takes one out. Whoever it is, first what would go.
  const mayTakeOut = async (c: Context) => {
    const campaignId = c.req.param("campaignId")!;
    const did = Did.safeParse(c.req.param("did"));
    const access = await requireCampaignMember(c, svc, campaignId, { evenIfEnded: true });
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
      return refusal(c, err);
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

  // Somebody the DM took out may join again. It doesn't put them back in.
  app.delete("/api/campaigns/:campaignId/removed/:did", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId, { dmOnly: true, evenIfEnded: true });
    if (access instanceof Response) return access;
    await letBackIn(svc, campaignId, c.req.param("did"));
    return c.body(null, 204);
  });
}

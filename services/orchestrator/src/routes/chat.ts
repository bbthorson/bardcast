import { ChatPage, RepliesResponse, SentResponse, MAX_AUDIO_UPLOAD_BYTES, type Campaign } from "@bardcast/domain";
import type { Context, Hono } from "hono";
import { z } from "zod";
import type { CoreServices } from "../ports/index.js";
import { ChatError, chatPage, endQuietStretch, learnFromPath, listTalkUnder, moveToTable, PathError, sayOnPath, sayUnder } from "../use-cases/index.js";
import { respond } from "./respond.js";
import { afterAnswering, audioBodyLimit, requireCampaignMember, validateAudioBlob } from "./shared.js";

const Key = z.string().min(1).max(1024);
const TalkSchema = z.object({
  under: Key,
  to: Key.optional(),
  /** On the path, it's their character replying. */
  as: z.literal("character").optional(),
});
const PathSchema = z.object({ asks: z.string().startsWith("did:").max(256).optional() });
const MoveSchema = z.object({ uri: Key });

const refused = (c: Context, err: unknown) => {
  if (err instanceof ChatError || err instanceof PathError) return c.json({ error: err.code, message: err.message }, err.code === "conflict" ? 409 : 404);
  throw err;
};

/** A recording, and what was sent with it. */
async function recorded<T extends object>(c: Context, schema: z.ZodType<T>): Promise<Response | (T & { audio: Blob })> {
  const form = await c.req.formData().catch(() => null);
  const { audio, ...fields } = Object.fromEntries(form ?? []);
  const parsed = schema.safeParse(fields);
  if (!parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
  if (!(audio instanceof Blob)) return c.json({ error: "validation_failed", message: "audio file is required" }, 400);
  const wrong = validateAudioBlob(audio);
  if (wrong) return audio.size > MAX_AUDIO_UPLOAD_BYTES ? c.json({ error: "payload_too_large", message: wrong }, 413) : c.json({ error: "validation_failed", message: wrong }, 400);
  return { ...parsed.data, audio };
}

/** The campaign as a group chat, and what people say under its posts (docs/table-talk.md). */
export function chatRoutes(app: Hono, svc: CoreServices): void {
  /** Talking on a road again after a quiet day: what was said before it counts from here. */
  const newStretch = async (c: Context, campaignId: string, campaign: Campaign) => {
    if (campaign.road && (await endQuietStretch(svc, campaignId))) afterAnswering(c, learnFromPath(svc, campaignId));
  };

  app.get("/api/campaigns/:campaignId/chat", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId);
    if (access instanceof Response) return access;
    const before = c.req.query("before");
    // One stream, newest last, for an app that asks. One installed before there was one gets posts with replies under them.
    const stream = c.req.query("stream") !== undefined;
    // For an app that knows what they are: one from before refuses a whole page over a kind of post it doesn't know.
    const arrivals = c.req.query("arrivals") !== undefined;
    // Signed, short-lived links to private recordings.
    c.header("cache-control", "no-store");
    return respond(c, ChatPage, await chatPage(svc, { campaignId, campaign: access.campaign, reader: { did: access.player.did, isDm: access.role === "dm" }, ...(before ? { before } : {}), stream, arrivals }));
  });

  app.get("/api/campaigns/:campaignId/chat/replies", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId);
    if (access instanceof Response) return access;
    c.header("cache-control", "no-store");
    try {
      return respond(c, RepliesResponse, { replies: await listTalkUnder(svc, { campaignId, campaign: access.campaign, under: c.req.query("under") ?? "", reader: access.player.did }) });
    } catch (err) {
      return refused(c, err);
    }
  });

  app.post("/api/campaigns/:campaignId/chat/replies", audioBodyLimit, async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId, { onRoad: true });
    if (access instanceof Response) return access;
    const said = await recorded(c, TalkSchema);
    if (said instanceof Response) return said;
    const { audio, under, to, as } = said;
    await newStretch(c, campaignId, access.campaign);
    try {
      const replyUri = await sayUnder(svc, { campaignId, campaign: access.campaign, did: access.player.did as `did:${string}`, under, ...(to ? { to } : {}), inCharacter: as === "character", audio });
      return respond(c, SentResponse, { replyUri }, 201);
    } catch (err) {
      return refused(c, err);
    }
  });

  // A post of its own on the path (docs/play.md), to everyone or to one of them.
  app.post("/api/campaigns/:campaignId/chat/path", audioBodyLimit, async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId, { onRoad: true });
    if (access instanceof Response) return access;
    const said = await recorded(c, PathSchema);
    if (said instanceof Response) return said;
    const { audio, asks } = said;
    await newStretch(c, campaignId, access.campaign);
    try {
      return respond(c, SentResponse, { replyUri: await sayOnPath(svc, { campaignId, campaign: access.campaign, did: access.player.did as `did:${string}`, ...(asks ? { asks } : {}), audio }) }, 201);
    } catch (err) {
      return refused(c, err);
    }
  });

  // "That was me": off the path, and to the table.
  app.post("/api/campaigns/:campaignId/chat/path/move", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId, { onRoad: true });
    if (access instanceof Response) return access;
    const parsed = MoveSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    try {
      await moveToTable(svc, { campaignId, did: access.player.did, uri: parsed.data.uri });
      return c.body(null, 204);
    } catch (err) {
      return refused(c, err);
    }
  });
}

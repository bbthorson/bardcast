import { ChatPage, RepliesResponse, SentResponse, MAX_AUDIO_UPLOAD_BYTES } from "@bardcast/domain";
import type { Context, Hono } from "hono";
import { z } from "zod";
import type { CoreServices } from "../ports/index.js";
import { ChatError, chatPage, listTalkUnder, sayUnder } from "../use-cases/index.js";
import { respond } from "./respond.js";
import { audioBodyLimit, requireCampaignMember, validateAudioBlob } from "./shared.js";

const Key = z.string().min(1).max(1024);
const TalkSchema = z.object({ under: Key, to: Key.optional() });

const refused = (c: Context, err: unknown) => {
  if (err instanceof ChatError) return c.json({ error: err.code, message: err.message }, 404);
  throw err;
};

/** The campaign as a group chat, and what people say under its posts (docs/table-talk.md). */
export function chatRoutes(app: Hono, svc: CoreServices): void {
  app.get("/api/campaigns/:campaignId/chat", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId);
    if (access instanceof Response) return access;
    const before = c.req.query("before");
    // Signed, short-lived links to private recordings.
    c.header("cache-control", "no-store");
    return respond(c, ChatPage, await chatPage(svc, { campaignId, campaign: access.campaign, reader: { did: access.player.did, isDm: access.role === "dm" }, ...(before ? { before } : {}) }));
  });

  app.get("/api/campaigns/:campaignId/chat/replies", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId);
    if (access instanceof Response) return access;
    c.header("cache-control", "no-store");
    try {
      return respond(c, RepliesResponse, { replies: await listTalkUnder(svc, { campaignId, campaign: access.campaign, under: c.req.query("under") ?? "" }) });
    } catch (err) {
      return refused(c, err);
    }
  });

  app.post("/api/campaigns/:campaignId/chat/replies", audioBodyLimit, async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId);
    if (access instanceof Response) return access;
    const form = await c.req.formData().catch(() => null);
    const audio = form?.get("audio");
    const parsed = TalkSchema.safeParse({ under: form?.get("under"), to: form?.get("to") ?? undefined });
    if (!parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    if (!(audio instanceof Blob)) return c.json({ error: "validation_failed", message: "audio file is required" }, 400);
    const wrong = validateAudioBlob(audio);
    if (wrong) return audio.size > MAX_AUDIO_UPLOAD_BYTES ? c.json({ error: "payload_too_large", message: wrong }, 413) : c.json({ error: "validation_failed", message: wrong }, 400);
    const { under, to } = parsed.data;
    try {
      const replyUri = await sayUnder(svc, { campaignId, campaign: access.campaign, did: access.player.did as `did:${string}`, under, ...(to ? { to } : {}), audio });
      return respond(c, SentResponse, { replyUri }, 201);
    } catch (err) {
      return refused(c, err);
    }
  });
}

import { HeardBy, Prompt, PromptIntent, PromptsResponse, SuggestionsResponse } from "@bardcast/domain";
import type { Hono } from "hono";
import { z } from "zod";
import type { CoreServices } from "../ports/index.js";
import { listPromptsWithAnswers, SeatError, publishPrompt, suggestPrompts } from "../use-cases/index.js";
import { respond } from "./respond.js";
import { requireCampaignMember, SEAT_ERROR_STATUS } from "./shared.js";

const PublishPromptSchema = z.object({
  title: z.string().min(1).max(300),
  scene: z.string().max(3000).optional(),
  audience: z.array(z.string()).default([]),
  heardBy: HeardBy.default("dm"),
  intent: PromptIntent.default("story"),
});

/** Questions the DM asks, and ideas for more. */
export function promptsRoutes(app: Hono, svc: CoreServices): void {
  app.get("/api/campaigns/:campaignId/prompts", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId);
    if (access instanceof Response) return access;

    return respond(c, PromptsResponse, { prompts: await listPromptsWithAnswers(svc, campaignId, { did: access.player.did, isDm: access.role === "dm" }) });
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
    return respond(c, Prompt, prompt, 201);
  });

  app.get("/api/campaigns/:campaignId/suggested-prompts", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId);
    if (access instanceof Response) return access;

    const characterIds = c.req.queries("character") ?? [];
    const storyParam = c.req.query("story");
    const includeStory = access.role === "dm" && (storyParam === "true" || storyParam === "1");
    try {
      const suggestions = await suggestPrompts(svc, { campaignId, characterIds, includeStory });
      return respond(c, SuggestionsResponse, { suggestions });
    } catch (err) {
      if (err instanceof SeatError) return c.json({ error: err.code, message: err.message }, SEAT_ERROR_STATUS[err.code]);
      throw err;
    }
  });
}

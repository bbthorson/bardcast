import {
  AnswersResponse,
  AtUri,
  MAX_AUDIO_UPLOAD_BYTES,
  PromptIntent,
  SecretsResponse,
  SentResponse,
  SyncRepliesResponse,
} from "@bardcast/domain";
import type { Hono } from "hono";
import { z } from "zod";
import type { CoreServices } from "../ports/index.js";
import {
  asks,
  reportFailure,
  whereToAnswer,
  listAnswers,
  listSecrets,
  tellSecret,
  syncCampaignReplies,
  ingestReplies,
  tableCharacterIds,
} from "../use-cases/index.js";
import { respond } from "./respond.js";
import { audioBodyLimit, validateAudioBlob, requireCampaignMember } from "./shared.js";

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

/** What players say: answers, secrets, and learning from them. */
export function answersRoutes(app: Hono, svc: CoreServices): void {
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
    return respond(c, AnswersResponse, { answers });
  });

  app.post("/api/campaigns/:campaignId/sync", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId, { dmOnly: true });
    if (access instanceof Response) return access;

    const result = await syncCampaignReplies(svc, { campaignId });
    return respond(c, SyncRepliesResponse, result);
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
    const did = access.player.did as `did:${string}`;
    // A question asked privately of someone else doesn't exist for this player.
    const mine = prompt && (prompt.heardBy === "party" || asks(prompt, { id: characterId, player: did }));
    const at = mine ? await whereToAnswer(svc, { campaignId, dm: access.campaign.dm, prompt, did }) : null;
    if (!at) {
      return c.json({ error: "not_found", message: "No published prompt with that promptUri in this campaign." }, 404);
    }

    // Post to Antiphony via gateway
    const replyUri = await svc.antiphony.createReply({
      promptUri: at.uri,
      promptCid: at.cid,
      space: at.space,
      audioBlob,
      actingDid: did,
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

    return respond(c, SentResponse, { replyUri }, 201);
  });

  app.get("/api/campaigns/:campaignId/secrets", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId);
    if (access instanceof Response) return access;

    const secrets = await listSecrets(svc, { campaignId, reader: { did: access.player.did, isDm: access.role === "dm" } });
    // Signed, short-lived links to private recordings.
    c.header("cache-control", "no-store");
    return respond(c, SecretsResponse, { secrets });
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
    return respond(c, SentResponse, { replyUri }, 201);
  });
}

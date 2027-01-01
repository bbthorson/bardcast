import {
  AtUri,
  ChapterScriptResponse,
  ChapterVisibility,
  PartyReadiness,
  ReadinessThresholds,
  RenderedChapterResponse,
  ScriptLine,
  type Chapter,
} from "@bardcast/domain";
import type { Context, Hono } from "hono";
import { z } from "zod";
import { chapterAudioKey } from "../adapters/r2-audio-storage.js";
import type { CoreServices } from "../ports/index.js";
import {
  checkReadiness,
  ChapterError,
  draftChapterScript,
  generateChapter,
  NotReadyError,
  planChapterRender,
  renderChapterAudio,
  SeatError,
  updateChapterScript,
} from "../use-cases/index.js";
import { respond } from "./respond.js";
import { refuseNonHost, requireCampaignMember, SEAT_ERROR_STATUS } from "./shared.js";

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

/** Readiness, and chapters: writing, editing, voicing and hearing them. */
export function chaptersRoutes(app: Hono, svc: CoreServices): void {
  app.get("/api/campaigns/:campaignId/readiness", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId);
    if (access instanceof Response) return access;

    const characterIds = c.req.queries("character") ?? [];
    try {
      const readiness = await checkReadiness(svc, { campaignId, characterIds });
      return respond(c, PartyReadiness, readiness);
    } catch (err) {
      if (err instanceof SeatError) return c.json({ error: err.code, message: err.message }, SEAT_ERROR_STATUS[err.code]);
      throw err;
    }
  });

  app.post("/api/campaigns/:campaignId/chapters", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId, { dmOnly: true });
    if (access instanceof Response) return access;
    const refused = await refuseNonHost(c, svc, access.player);
    if (refused) return refused;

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
      return parsed.data.mode === "script_only"
        ? respond(c, ChapterScriptResponse, await draftChapterScript(svc, common), 201)
        : respond(c, RenderedChapterResponse, await generateChapter(svc, common), 201);
    } catch (err) {
      if (err instanceof SeatError) {
        return c.json({ error: err.code, message: err.message }, SEAT_ERROR_STATUS[err.code]);
      }
      if (err instanceof NotReadyError) {
        return c.json({ error: "not_ready", message: "The party isn't ready yet.", blocking: err.blocking }, 409);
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
      return respond(c, ChapterScriptResponse, result);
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
    const refused = await refuseNonHost(c, svc, access.player);
    if (refused) return refused;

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
      return respond(c, RenderedChapterResponse, result);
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

    const chapter = (await svc.store.listChapters(campaignId)).find((ch) => `chapter.${campaignId}.${ch.index}` === chapterId);
    if (!chapter || (access.role !== "dm" && (chapter.visibility === "dm_draft" || chapter.status === "script_ready"))) {
      return c.json({ error: "not_found", message: "Chapter audio not found." }, 404);
    }
    return sendChapterAudio(c, svc, campaignId, chapter);
  });
}

/** A chapter's sound, to play, or with `saveAs` to keep. The caller has checked that they may hear it. */
export async function sendChapterAudio(c: Context, svc: CoreServices, campaignId: string, chapter: Chapter, saveAs?: string): Promise<Response> {
  const audio = await svc.audioStorage?.get(chapterAudioKey(campaignId, `chapter.${campaignId}.${chapter.index}`));
  if (audio) {
    const body = audio.body instanceof Uint8Array ? audio.body.slice().buffer : audio.body;
    return new Response(body, {
      status: 200,
      headers: {
        "content-type": audio.contentType,
        "cache-control": "private, max-age=3600",
        ...(saveAs ? { "content-disposition": attachment(saveAs, `chapter-${chapter.index}.mp3`) } : {}),
      },
    });
  }
  const signed = chapter.antiphonyPostUri && (await svc.antiphony.playbackUrl(chapter.antiphonyPostUri));
  return signed ? c.redirect(signed, 302) : c.json({ error: "not_found", message: "Chapter audio not found." }, 404);
}

/** `plain` is for a browser that can't read the real name, which may be in any script. */
function attachment(name: string, plain: string): string {
  // No slashes or colons, which a file's name can't have everywhere. A lone half of a character can't be encoded at all.
  const safe = name.replace(/[\\/:*?"<>|\p{Cc}\p{Cs}]+/gu, " ").replace(/\s+/g, " ");
  return `attachment; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(safe).replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}

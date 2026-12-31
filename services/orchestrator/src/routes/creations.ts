import {
  AbilityScores,
  BackgroundIncreases,
  CardLine,
  ConfirmedCreation,
  CreationsResponse,
  CreationView,
  DiscardedResponse,
  MAX_AUDIO_UPLOAD_BYTES,
  OpenerId,
  QuestionAudioResponse,
} from "@bardcast/domain";
import { Hono, type Context } from "hono";
import { z } from "zod";
import type { CoreServices } from "../ports/index.js";
import {
  advanceCreation,
  answerCreation,
  confirmCharacter,
  confirmName,
  CreationError,
  getCreation,
  discardCreation,
  listCreations,
  pickAttribute,
  proposeCharacter,
  publishCharacter,
  questionAudio,
  refuseAttribute,
  reviseLine,
  reportFailure,
  startCreation,
  suggestCharacter,
} from "../use-cases/index.js";
import { respond } from "./respond.js";
import { afterAnswering, audioBodyLimit, seeItThrough, validateAudioBlob, resolvePlayer } from "./shared.js";

/** Nothing has to be sent. */
const StartCreationSchema = z.object({ opener: OpenerId.optional() }).nullable();

const PickAttributeSchema = z.object({ attribute: z.string().min(1).max(40), value: z.string().min(1).max(60) });

const RefuseAttributeSchema = z.object({ attribute: z.string().min(1).max(40) });

const ConfirmNameSchema = z.object({ name: z.string().min(1).max(120) });

const SuggestSchema = z.object({ name: z.string().min(1).max(120).optional() });

const ReviseLineSchema = z.object({ line: CardLine });

const ConfirmCharacterSchema = z.object({
  abilities: AbilityScores,
  backgroundIncreases: BackgroundIncreases,
  // An app from before this was asked doesn't send it, and that isn't a yes.
  toAccount: z.literal(true).optional(),
});

const CREATION_ERROR_STATUS = { not_found: 404, forbidden: 403, conflict: 409, invalid: 400 } as const;

/** Character creation, session zero (docs/character-creation.md). */
export function creationsRoutes(app: Hono, svc: CoreServices): void {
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

  app.get("/api/creations", asPlayer(async (c, did) => respond(c, CreationsResponse, { creations: await listCreations(svc, { did }) })));

  app.post(
    "/api/creations",
    asPlayer(async (c, did) => {
      const parsed = await parseBody(c, StartCreationSchema);
      if (!parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
      return respond(c, CreationView, await startCreation(svc, { did, opener: parsed.data?.opener }), 201);
    }),
  );

  app.get("/api/creations/:id", asPlayer(async (c, did) => respond(c, CreationView, await getCreation(svc, { id: c.req.param("id")!, did }))));

  app.delete(
    "/api/creations/:id",
    asPlayer(async (c, did) => {
      await discardCreation(svc, { id: c.req.param("id")!, did });
      return respond(c, DiscardedResponse, { ok: true });
    }),
  );

  // Whether they may watch it. worker.ts asks before it opens the socket (ports/live.ts).
  app.get(
    "/api/creations/:id/live",
    asPlayer(async (c, did) => {
      await getCreation(svc, { id: c.req.param("id")!, did });
      return c.body(null, 204);
    }),
  );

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
      const answered = answerCreation(svc, { id: c.req.param("id")!, did, ...(audio ? { audio } : {}), ...(text ? { text } : {}) });
      return respond(c, CreationView, await seeItThrough(c, answered));
    }),
  );

  // A fresh link to hear the narrator ask question `turn`. Signed and short-lived: play it, don't keep it.
  app.get(
    "/api/creations/:id/turns/:turn/audio",
    asPlayer(async (c, did) => {
      const turn = Number(c.req.param("turn"));
      if (!Number.isInteger(turn) || turn < 0) return c.json({ error: "validation_failed", message: "turn must be an index" }, 400);
      const url = await questionAudio(svc, { id: c.req.param("id")!, did, turn });
      return url ? respond(c, QuestionAudioResponse, { url }) : c.json({ error: "not_found", message: "that question has no audio" }, 404);
    }),
  );

  // Move on without the player: picks up a transcript Antiphony finished, or retries a failed step.
  app.post("/api/creations/:id/advance", asPlayer(async (c, did) => respond(c, CreationView, await seeItThrough(c, advanceCreation(svc, { id: c.req.param("id")!, did })))));

  app.post(
    "/api/creations/:id/pick",
    asPlayer(async (c, did) => {
      const parsed = await parseBody(c, PickAttributeSchema);
      if (!parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
      return respond(c, CreationView, await pickAttribute(svc, { id: c.req.param("id")!, did, ...parsed.data }));
    }),
  );

  app.post(
    "/api/creations/:id/refuse",
    asPlayer(async (c, did) => {
      const parsed = await parseBody(c, RefuseAttributeSchema);
      if (!parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
      return respond(c, CreationView, await refuseAttribute(svc, { id: c.req.param("id")!, did, ...parsed.data }));
    }),
  );

  app.post(
    "/api/creations/:id/name",
    asPlayer(async (c, did) => {
      const parsed = await parseBody(c, ConfirmNameSchema);
      if (!parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
      return respond(c, CreationView, await confirmName(svc, { id: c.req.param("id")!, did, name: parsed.data.name }));
    }),
  );

  // Enough said: somebody they could be, to change or keep.
  app.post(
    "/api/creations/:id/suggest",
    asPlayer(async (c, did) => {
      const parsed = await parseBody(c, SuggestSchema);
      if (!parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
      return respond(c, CreationView, await suggestCharacter(svc, { id: c.req.param("id")!, did, name: parsed.data.name }));
    }),
  );

  app.post("/api/creations/:id/propose", asPlayer(async (c, did) => respond(c, CreationView, await proposeCharacter(svc, { id: c.req.param("id")!, did }))));

  app.post(
    "/api/creations/:id/revise",
    asPlayer(async (c, did) => {
      const parsed = await parseBody(c, ReviseLineSchema);
      if (!parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
      return respond(c, CreationView, await reviseLine(svc, { id: c.req.param("id")!, did, line: parsed.data.line }));
    }),
  );

  app.post(
    "/api/creations/:id/confirm",
    asPlayer(async (c, did) => {
      const parsed = await parseBody(c, ConfirmCharacterSchema);
      if (!parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
      const { toAccount, ...placed } = parsed.data;
      const saved = await confirmCharacter(svc, { id: c.req.param("id")!, did, ...placed, ...(toAccount ? { toAccount } : {}) });
      afterAnswering(c, publishCharacter(svc, saved.characterId));
      return respond(c, ConfirmedCreation, saved, 201);
    }),
  );
}

import { Hono } from "hono";
import { cors } from "hono/cors";
import { AntiphonyError } from "./ports/antiphony-gateway.js";
import type { CoreServices } from "./ports/index.js";
import { alertsRoutes } from "./routes/alerts.js";
import { antiphonyRoutes } from "./routes/antiphony.js";
import { answersRoutes } from "./routes/answers.js";
import { atprotoRoutes } from "./routes/atproto.js";
import { campaignsRoutes } from "./routes/campaigns.js";
import { chaptersRoutes } from "./routes/chapters.js";
import { chatRoutes } from "./routes/chat.js";
import { chatsRoutes } from "./routes/chats.js";
import { creationsRoutes } from "./routes/creations.js";
import { groupsRoutes } from "./routes/groups.js";
import { hostsRoutes } from "./routes/hosts.js";
import { placesRoutes } from "./routes/places.js";
import { playersRoutes } from "./routes/players.js";
import { promptsRoutes } from "./routes/prompts.js";
import { rpgActorRoutes } from "./routes/rpg-actor.js";
import { reportFailure } from "./use-cases/index.js";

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

  atprotoRoutes(app, svc);
  antiphonyRoutes(app, svc);
  campaignsRoutes(app, svc);
  chatsRoutes(app, svc);
  groupsRoutes(app, svc);
  alertsRoutes(app, svc);
  hostsRoutes(app, svc);
  playersRoutes(app, svc);
  rpgActorRoutes(app, svc);
  promptsRoutes(app, svc);
  answersRoutes(app, svc);
  chatRoutes(app, svc);
  placesRoutes(app, svc);
  chaptersRoutes(app, svc);
  creationsRoutes(app, svc);

  return app;
}

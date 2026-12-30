import { WEBHOOK_SIGNATURE_HEADER } from "@phonicfactory/antiphony-shared";
import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { ANTIPHONY_EVENTS_PATH } from "../adapters/antiphony-events.js";
import type { CoreServices } from "../ports/index.js";
import { answerHeard, replyHeard, reportFailure } from "../use-cases/index.js";
import { afterAnswering } from "./shared.js";

/** What Antiphony tells us (ports/antiphony-events.ts). Its signature is its sign-in. */
export function antiphonyRoutes(app: Hono, svc: CoreServices): void {
  app.post(ANTIPHONY_EVENTS_PATH, bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
    if (!svc.antiphonyEvents) return c.json({ error: "not_found", message: "Not listening for these." }, 404);
    const news = await svc.antiphonyEvents.read(await c.req.arrayBuffer(), c.req.header(WEBHOOK_SIGNATURE_HEADER));
    if (news.kind === "forged") return c.json({ error: "unauthorized", message: "That isn't signed by Antiphony." }, 401);
    // Antiphony waits for our answer before it goes on, so do the work after.
    if (news.kind === "heard") {
      afterAnswering(
        c,
        Promise.all([
          replyHeard(svc, news.uri).catch((err: unknown) => reportFailure(svc, "creation", news.uri, err)),
          answerHeard(svc, news.uri).catch((err: unknown) => reportFailure(svc, "reading", news.uri, err)),
        ]).then(() => undefined),
      );
    }
    return c.body(null, 204);
  });
}

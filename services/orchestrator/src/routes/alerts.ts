import {
  AlertsSetup,
  AppFailureReport,
  DeviceResponse,
  FailureKind,
  FailuresResponse,
  type Player,
  PushSubscription,
} from "@bardcast/domain";
import type { Hono } from "hono";
import type { CoreServices } from "../ports/index.js";
import { reportFailure } from "../use-cases/index.js";
import { respond } from "./respond.js";
import { resolvePlayer } from "./shared.js";

/** Alerts on people's own devices, and what went wrong for whoever runs Bardcast. */
export function alertsRoutes(app: Hono, svc: CoreServices): void {
  const isOperator = (player: Player | null) => Boolean(player && svc.operators?.some((did) => did === player.did));

  app.get("/api/alerts", async (c) =>
    respond(c, AlertsSetup, { publicKey: svc.alerts?.publicKey() ?? null, operator: Boolean(svc.operators?.length) && isOperator(await resolvePlayer(c, svc)) }),
  );

  app.post("/api/failures", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    const parsed = AppFailureReport.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    const { kind, detail } = parsed.data;
    await reportFailure(svc, kind, `${player.did}: ${detail.slice(0, 80)}`, new Error(detail));
    return c.body(null, 204);
  });

  app.get("/api/failures", async (c) => {
    if (!isOperator(await resolvePlayer(c, svc))) return c.json({ error: "not_found", message: "Not found." }, 404);
    return respond(c, FailuresResponse, { failures: await svc.store.listFailures() });
  });

  app.delete("/api/failures/:kind", async (c) => {
    if (!isOperator(await resolvePlayer(c, svc))) return c.json({ error: "not_found", message: "Not found." }, 404);
    const kind = FailureKind.safeParse(c.req.param("kind"));
    if (!kind.success) return c.json({ error: "not_found", message: "Not found." }, 404);
    await svc.store.deleteFailure(kind.data);
    return c.body(null, 204);
  });

  app.post("/api/alerts/devices", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    if (!svc.alerts) return c.json({ error: "not_configured", message: "Alerts aren't available." }, 501);
    const parsed = PushSubscription.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    if (!svc.alerts.accepts(parsed.data.endpoint)) {
      return c.json({ error: "validation_failed", message: "That isn't a browser's push service." }, 400);
    }
    // No `kinds` means "as this player left it". A device new to them gets episodes only.
    const known = (await svc.store.listPushSubscriptions(player.did)).find((d) => d.endpoint === parsed.data.endpoint);
    const kinds = parsed.data.kinds ?? known?.kinds ?? ["episode"];
    await svc.store.putPushSubscription(player.did, { ...parsed.data, kinds });
    return respond(c, DeviceResponse, { kinds });
  });

  app.delete("/api/alerts/devices", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    const parsed = PushSubscription.pick({ endpoint: true }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    await svc.store.deletePushSubscription(player.did, parsed.data.endpoint);
    return c.body(null, 204);
  });
}

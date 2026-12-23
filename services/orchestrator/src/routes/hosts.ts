import { AddHost, Host, HostsResponse } from "@bardcast/domain";
import type { Hono } from "hono";
import type { CoreServices } from "../ports/index.js";
import { addHost, isOperator } from "../use-cases/index.js";
import { respond } from "./respond.js";
import { resolvePlayer } from "./shared.js";

/** Who may host campaigns. Only whoever runs Bardcast can see the list or change it; to anyone else it isn't there. */
export function hostsRoutes(app: Hono, svc: CoreServices): void {
  app.use("/api/hosts/*", async (c, next) => {
    if (!isOperator(svc, (await resolvePlayer(c, svc))?.did)) return c.json({ error: "not_found", message: "Not found." }, 404);
    return next();
  });

  app.get("/api/hosts", async (c) => respond(c, HostsResponse, { hosts: await svc.store.listHosts() }));

  app.post("/api/hosts", async (c) => {
    const parsed = AddHost.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "validation_failed", message: "Enter their whole handle, like wren.bsky.social." }, 400);
    const host = await addHost(svc, parsed.data.handle);
    if (!host) return c.json({ error: "handle_not_found", message: "We couldn't find anyone with that handle." }, 404);
    return respond(c, Host, host, 201);
  });

  app.delete("/api/hosts/:did", async (c) => {
    await svc.store.deleteHost(c.req.param("did"));
    return c.body(null, 204);
  });
}

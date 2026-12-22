import { Did } from "@bardcast/domain";
import type { Hono } from "hono";
import { z } from "zod";
import { type CoreServices, GroupHostError } from "../ports/index.js";
import { GroupUseCaseError, joinCampaignGroup, leaveCampaignGroup, linkCampaignGroup, lookupGroup } from "../use-cases/index.js";
import { resolvePlayer } from "./shared.js";

const LinkCampaignGroupSchema = z.object({
  groupDid: Did.nullable(),
});

const GROUP_ERROR_STATUS = { unavailable: 501, not_found: 404, forbidden: 403, invalid: 400 } as const;

const GROUP_HOST_ERROR_STATUS = {
  unauthorized: 401,
  scope_missing: 403,
  not_found: 404,
  join_closed: 403,
  forbidden: 403,
  upstream: 502,
} as const;

/** Atmosphere Groups (`org.atgrp.*`): linking one to a campaign, joining and leaving. */
export function groupsRoutes(app: Hono, svc: CoreServices): void {
  // Look up an Atmosphere Group's public metadata (org.atgrp.about + config)
  app.get("/api/groups/:did", async (c) => {
    const parsed = Did.safeParse(c.req.param("did"));
    if (!parsed.success) {
      return c.json({ error: "validation_failed", message: "Must be a valid DID." }, 400);
    }
    try {
      const group = await lookupGroup(svc, parsed.data as `did:${string}`);
      if (!group) {
        return c.json({ error: "not_found", message: `Atmosphere Group ${parsed.data} not found.` }, 404);
      }
      return c.json({ group });
    } catch (err) {
      if (err instanceof GroupUseCaseError) {
        return c.json({ error: err.code, message: err.message }, GROUP_ERROR_STATUS[err.code]);
      }
      if (err instanceof GroupHostError) {
        return c.json({ error: err.code, message: err.message }, GROUP_HOST_ERROR_STATUS[err.code]);
      }
      throw err;
    }
  });

  // Link or unlink an Atmosphere Group DID on a campaign (DM-only)
  app.put("/api/campaigns/:campaignId/group", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) {
      return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    }
    const raw = await c.req.json().catch(() => null);
    const parsed = LinkCampaignGroupSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    }
    try {
      const result = await linkCampaignGroup(svc, {
        campaignId: c.req.param("campaignId"),
        actorDid: player.did as `did:${string}`,
        groupDid: parsed.data.groupDid as `did:${string}` | null,
      });
      return c.json(result);
    } catch (err) {
      if (err instanceof GroupUseCaseError) {
        return c.json({ error: err.code, message: err.message }, GROUP_ERROR_STATUS[err.code]);
      }
      if (err instanceof GroupHostError) {
        return c.json({ error: err.code, message: err.message }, GROUP_HOST_ERROR_STATUS[err.code]);
      }
      throw err;
    }
  });

  // Request membership in the campaign's Atmosphere Group (and confirm if immediately joined)
  app.post("/api/campaigns/:campaignId/group/join", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) {
      return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    }
    try {
      const result = await joinCampaignGroup(svc, {
        campaignId: c.req.param("campaignId"),
        playerDid: player.did as `did:${string}`,
      });
      return c.json(result);
    } catch (err) {
      if (err instanceof GroupUseCaseError) {
        return c.json({ error: err.code, message: err.message }, GROUP_ERROR_STATUS[err.code]);
      }
      if (err instanceof GroupHostError) {
        return c.json({ error: err.code, message: err.message }, GROUP_HOST_ERROR_STATUS[err.code]);
      }
      throw err;
    }
  });

  // Leave the campaign's Atmosphere Group and delete membership confirmation
  app.post("/api/campaigns/:campaignId/group/leave", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) {
      return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    }
    try {
      const result = await leaveCampaignGroup(svc, {
        campaignId: c.req.param("campaignId"),
        playerDid: player.did as `did:${string}`,
      });
      return c.json(result);
    } catch (err) {
      if (err instanceof GroupUseCaseError) {
        return c.json({ error: err.code, message: err.message }, GROUP_ERROR_STATUS[err.code]);
      }
      if (err instanceof GroupHostError) {
        return c.json({ error: err.code, message: err.message }, GROUP_HOST_ERROR_STATUS[err.code]);
      }
      throw err;
    }
  });
}

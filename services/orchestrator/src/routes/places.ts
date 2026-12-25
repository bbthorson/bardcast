import { HeardBy, Moment, Place, PlaceResponse, PlayerPlaceResponse } from "@bardcast/domain";
import { Hono, type Context } from "hono";
import { z } from "zod";
import type { CoreServices } from "../ports/index.js";
import {
  addMoment,
  changeMoment,
  currentPlace,
  describePlace,
  draftMoments,
  learnFromPath,
  openPlace,
  PlaceError,
  placeForPlayer,
  removeMoment,
  swapMoment,
} from "../use-cases/index.js";
import { respond } from "./respond.js";
import { afterAnswering, requireCampaignMember } from "./shared.js";

const DescribePlaceSchema = Place.pick({ name: true, aim: true }).partial();

const AddMomentSchema = Moment.pick({ title: true, scene: true, audience: true, heardBy: true, intent: true }).extend({
  spot: Moment.shape.spot.optional(),
});

/** No defaults here: a field left out stays as it was. */
const ChangeMomentSchema = z.object({
  title: Moment.shape.title.optional(),
  scene: Moment.shape.scene,
  audience: z.array(z.string().min(1).max(256)).max(32).optional(),
  heardBy: HeardBy.optional(),
  spot: Moment.shape.spot.optional(),
  status: Moment.shape.status.optional(),
});

const PLACE_ERROR_STATUS = { not_found: 404, conflict: 409, invalid: 400, unavailable: 503 } as const;

/** Places: the tavern and the camp (docs/places.md). */
export function placesRoutes(app: Hono, svc: CoreServices): void {
  // Where the party is now. The DM gets everything; a player only what's been opened to them.
  app.get("/api/campaigns/:campaignId/place", async (c) => {
    const campaignId = c.req.param("campaignId");
    const access = await requireCampaignMember(c, svc, campaignId);
    if (access instanceof Response) return access;
    if (access.role === "dm") return respond(c, PlaceResponse, { place: await currentPlace(svc, campaignId) });
    return respond(c, PlayerPlaceResponse, { place: await placeForPlayer(svc, { campaignId, did: access.player.did }) });
  });

  /** A change to the place, by its DM. Every one answers with the place as it now stands. */
  const asPlaceDm =
    <T>(schema: z.ZodType<T> | null, change: (input: { campaignId: string; dmDid: `did:${string}`; momentId: string; body: T }) => Promise<Place>) =>
    async (c: Context): Promise<Response> => {
      const campaignId = c.req.param("campaignId")!;
      const access = await requireCampaignMember(c, svc, campaignId, { dmOnly: true });
      if (access instanceof Response) return access;
      const parsed = schema?.safeParse(await c.req.json().catch(() => null));
      if (parsed && !parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
      try {
        const place = await change({
          campaignId,
          dmDid: access.player.did as `did:${string}`,
          momentId: c.req.param("momentId") ?? "",
          body: parsed?.data as T,
        });
        return respond(c, PlaceResponse, { place });
      } catch (err) {
        if (err instanceof PlaceError) return c.json({ error: err.code, message: err.message }, PLACE_ERROR_STATUS[err.code]);
        throw err;
      }
    };

  const placePath = "/api/campaigns/:campaignId/place";

  app.put(placePath, asPlaceDm(DescribePlaceSchema, ({ campaignId, body }) => describePlace(svc, campaignId, body)));

  app.post(`${placePath}/draft`, asPlaceDm(null, ({ campaignId }) => draftMoments(svc, campaignId)));

  app.post(`${placePath}/open`, async (c) => {
    const opened = await asPlaceDm(null, ({ campaignId, dmDid }) => openPlace(svc, { campaignId, dmDid }))(c);
    // Arriving ends the path. Nobody waits while we learn from what was said on it.
    if (opened.ok) afterAnswering(c, learnFromPath(svc, c.req.param("campaignId")));
    return opened;
  });

  app.post(`${placePath}/moments`, asPlaceDm(AddMomentSchema, ({ campaignId, body }) => addMoment(svc, campaignId, body)));

  app.put(`${placePath}/moments/:momentId`, asPlaceDm(ChangeMomentSchema, ({ campaignId, momentId, body }) => changeMoment(svc, campaignId, momentId, body)));

  app.delete(`${placePath}/moments/:momentId`, asPlaceDm(null, ({ campaignId, momentId }) => removeMoment(svc, campaignId, momentId)));

  app.post(`${placePath}/moments/:momentId/swap`, asPlaceDm(null, ({ campaignId, momentId }) => swapMoment(svc, campaignId, momentId)));
}

import { playerSpace, whisperSpace, type SpaceKey } from "@bardcast/domain";
import type { CoreServices } from "../ports/index.js";

/**
 * A player's own spaces at Antiphony, for what accounts can't keep. Their
 * addresses don't say whose they are, so Bardcast keeps that
 * (`Store.claimSpaceKey`). To reply to something, use `spaceOfPost`: a space
 * made before addresses were random still holds what was asked there.
 */

/** What this player and the DM say alone in a campaign. The DM has one too, for what's put to several at once. */
export async function whisperAtAntiphony(svc: CoreServices, campaignId: string, did: string): Promise<SpaceKey> {
  return whisperSpace(await svc.store.claimSpaceKey({ did, campaignId }, crypto.randomUUID()));
}

/** Making characters. */
export async function creationSpace(svc: CoreServices, did: string): Promise<SpaceKey> {
  return playerSpace(await svc.store.claimSpaceKey({ did }, crypto.randomUUID()));
}

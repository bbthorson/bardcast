import { goneForGoodAt, type Campaign } from "@bardcast/domain";
import type { CoreServices } from "../ports/index.js";
import { accessChanged } from "./access-changes.js";
import { reportFailure } from "./failures.js";

/**
 * Deleting a campaign (docs/deleting-a-campaign.md). It's hidden from everyone at
 * once: the store doesn't find it, so its pages, its invites and its chapters
 * are gone too. Nothing is lost yet, and its DM can bring it back. The caller has
 * checked that it's the DM.
 *
 * TODO(bardcast): delete it for good after `DELETED_KEPT_DAYS` (step 3 there).
 */
export async function deleteCampaign(svc: CoreServices, campaignId: string, campaign: Campaign): Promise<void> {
  const deletedAt = svc.clock().toISOString();
  await svc.store.markCampaignDeleted(campaignId, deletedAt);
  await accessChanged(svc, campaignId);
  await tellParty(svc, campaignId, campaign, { about: "deleted", until: goneForGoodAt(deletedAt) });
}

/** Bring one back as it was, invites and all. */
export async function restoreCampaign(svc: CoreServices, campaignId: string, campaign: Campaign): Promise<void> {
  await svc.store.unmarkCampaignDeleted(campaignId);
  await accessChanged(svc, campaignId);
  await tellParty(svc, campaignId, campaign, { about: "restored" });
}

/** It's done, whether or not anyone's phone rings. */
async function tellParty(svc: CoreServices, campaignId: string, campaign: Campaign, what: { about: "deleted"; until: string } | { about: "restored" }): Promise<void> {
  try {
    await svc.engagement.notify({
      ...what,
      // The same for both, so being brought back replaces being deleted.
      ref: `deleted.${campaignId}`,
      campaignTitle: campaign.title,
      url: "/campaigns",
      audience: campaign.party.map((uri) => uri.slice("at://".length) as `did:${string}`).filter((did) => did !== campaign.dm),
    });
  } catch (err) {
    await reportFailure(svc, "alerts", campaignId, err);
  }
}

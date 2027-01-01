import { parseSpaceUri } from "@bardcast/domain";
import type { CoreServices } from "../ports/index.js";
import { reportFailure } from "./failures.js";
import { campaignEvenIfDeleted, whoMayUse } from "./space-access.js";

/** Campaigns to catch up in one run. */
const AT_ONCE = 10;

/**
 * Who's in a campaign changed, it has a new space, or it was deleted or brought back: tell Bouncer, which
 * answers the DM's PDS. It's written down first, so if Bouncer is away it's told
 * later (`settleAccess`). Never throws: whoever joined or left has, either way.
 */
export async function accessChanged(svc: CoreServices, campaignId: string): Promise<void> {
  if (!svc.spacePolicies) return;
  await svc.store.putAccessChange(campaignId, svc.clock().toISOString());
  await tell(svc, campaignId);
}

/** Tell Bouncer what it couldn't be told before. Runs every 15 minutes (worker.ts). */
export async function settleAccess(svc: CoreServices): Promise<void> {
  if (!svc.spacePolicies) return;
  for (const campaignId of await svc.store.listAccessChanges(AT_ONCE)) await tell(svc, campaignId);
}

/** In turn, and from the campaign as it is by then, so whoever's last says what's so now. */
async function tell(svc: CoreServices, campaignId: string): Promise<void> {
  const work = async () => {
    const { spacePolicies: policies, managingApp } = svc;
    if (!policies || !managingApp) return;
    const [found, alone] = await Promise.all([campaignEvenIfDeleted(svc, campaignId), svc.store.listPrivateSpaces(campaignId)]);
    if (found) {
      const { campaign } = found;
      const spaces = [...(campaign.space ? [{ space: campaign.space, did: undefined }] : []), ...alone];
      await Promise.all(
        spaces.map(async ({ space: uri, did }) => {
          const space = parseSpaceUri(uri);
          const may = space && whoMayUse(found, space, managingApp.appDid, did);
          if (may) await policies.put(uri, may);
        }),
      );
    }
    await svc.store.deleteAccessChange(campaignId);
  };
  try {
    await (svc.live ? svc.live.inTurn(`access:${campaignId}`, work) : work());
  } catch (err) {
    // To the back, so one that keeps failing doesn't hold up the others.
    await svc.store.putAccessChange(campaignId, svc.clock().toISOString());
    await reportFailure(svc, "access", campaignId, err);
  }
}

import { parseWhisperKey, SpaceTypes, type Campaign, type SpaceRefParts } from "@bardcast/domain";
import type { CoreServices } from "../ports/index.js";

/** Who an account is in a campaign's space: its DM, a party member, or nobody. */
export type CampaignRole = "dm" | "member";

/**
 * A campaign is an atproto space (`campaignSpace`), and this is its membership
 * rule: the DM and the party. It is the ONE rule. The space host's
 * `checkAccess` callback and every one of Bardcast's own campaign routes ask
 * it, so what a member may do through Bardcast never drifts from what their
 * PDS would let them do in the space.
 */
export function campaignRole(campaign: Campaign, did: string | undefined): CampaignRole | null {
  if (!did) return null;
  if (campaign.dm === did) return "dm";
  return campaign.party.includes(`at://${did}` as never) ? "member" : null;
}

/** `com.atproto.managedspace.checkAccess`'s answer. */
export interface SpaceAccess {
  read: boolean;
  write: boolean;
}

const NONE: SpaceAccess = { read: false, write: false };
const MEMBER: SpaceAccess = { read: true, write: true };

/** A campaign's spaces are hosted under Bardcast's DID or its linked Atmosphere Group's. */
const hostsCampaign = (campaign: Campaign, authority: string, appDid: string) =>
  authority === appDid || (campaign.groupDid !== undefined && authority === campaign.groupDid);

/**
 * Bardcast's answer, as the managing app of its spaces, to "may this account
 * read or write this space?" (`com.atproto.managedspace.checkAccess`).
 *
 *  - A campaign's space: its DM and its party, both read and write (the DM
 *    posts prompts; players post replies).
 *  - A player's space: that player alone.
 *  - A whisper space: that player, while they're in the campaign, and its DM.
 *  - Without `repo`, the host is asking about public reads. None of Bardcast's
 *    spaces is public.
 *  - A space Bardcast isn't the authority of, or doesn't know: no access.
 *
 * Only a definite answer comes back as `{ read: false, write: false }`. A
 * failure (the store is down) throws, and the host reports that as
 * `UpstreamFailure`, which nobody takes for a loss of access.
 *
 * The space's authority itself never reaches here: hosts authorize it under
 * every policy. Bardcast writes as the authority (chapters, the narrator).
 *
 * `clientId` (the OAuth client the account is using) is not checked: any app a
 * member uses may read what the member may read. TODO(bardcast): decide whether
 * campaign audio is readable only through Bardcast's own client.
 *
 * TODO(bardcast): a question the DM asks several players at once but hears alone
 * (`Prompt.heardBy: "dm"`) sits in the campaign's space with the rest; only one
 * put to a single player goes in their whisper space. Bardcast's own routes
 * keep those answers from the party, and every read goes through them today,
 * but this rule would let a member's own client read them. Before a PDS hosts
 * campaign spaces, split such a question into a whisper per player.
 */
export async function checkSpaceAccess(
  svc: CoreServices,
  input: { space: SpaceRefParts; appDid: string; repo?: string; clientId?: string },
): Promise<SpaceAccess> {
  const { space, repo } = input;
  if (!repo) return NONE;

  switch (space.spaceType) {
    case SpaceTypes.campaign: {
      const campaign = await svc.store.getCampaign(space.skey);
      if (!campaign) return NONE;
      if (!hostsCampaign(campaign, space.authority, input.appDid)) return NONE;
      return campaignRole(campaign, repo) ? MEMBER : NONE;
    }
    case SpaceTypes.whisper: {
      const whisper = parseWhisperKey(space.skey);
      const campaign = whisper && (await svc.store.getCampaign(whisper.campaignId));
      if (!campaign || !hostsCampaign(campaign, space.authority, input.appDid)) return NONE;
      const role = campaignRole(campaign, repo);
      return role === "dm" || (role === "member" && whisper.did === repo) ? MEMBER : NONE;
    }
    case SpaceTypes.player:
      if (space.authority !== input.appDid) return NONE;
      return space.skey === repo ? MEMBER : NONE;
    default:
      return NONE;
  }
}

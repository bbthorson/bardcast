import { SpaceTypes, type Campaign, type SpaceRefParts } from "@bardcast/domain";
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

/**
 * Bardcast's answer, as the managing app of its spaces, to "may this account
 * read or write this space?" (`com.atproto.managedspace.checkAccess`).
 *
 *  - A campaign's space: its DM and its party, both read and write (the DM
 *    posts prompts; players post replies).
 *  - A player's space: that player alone.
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
 * TODO(bardcast): answers the DM asked to hear alone (`Prompt.heardBy: "dm"`)
 * sit in the campaign's space with the rest. Bardcast's own routes keep them
 * from the party, and every read goes through those today, but this answer
 * would let a member's own client read them. Before a PDS hosts campaign
 * spaces, build the whisper space (docs/behavior-model-and-secrets.md §5.1).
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
      // Recognize spaces hosted under Bardcast's DID or the campaign's linked Atmosphere Group DID.
      const isCampaignAuthority =
        space.authority === input.appDid ||
        (campaign.groupDid !== undefined && space.authority === campaign.groupDid);
      if (!isCampaignAuthority) return NONE;
      return campaignRole(campaign, repo) ? MEMBER : NONE;
    }
    case SpaceTypes.player:
      if (space.authority !== input.appDid) return NONE;
      return space.skey === repo ? MEMBER : NONE;
    default:
      return NONE;
  }
}

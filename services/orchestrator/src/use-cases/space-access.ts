import { parseWhisperKey, spaceUri, SpaceTypes, type Campaign, type SpaceParts } from "@bardcast/domain";
import type { CoreServices, SpaceAccessList } from "../ports/index.js";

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

/** A campaign, and whether its DM has deleted it. */
interface EvenIfDeleted {
  campaign: Campaign;
  deleted: boolean;
}

/** For deciding who gets into its spaces, which are still there while it's deleted. Anything else asks `getCampaign`, which doesn't find those. */
export async function campaignEvenIfDeleted(svc: CoreServices, campaignId: string): Promise<EvenIfDeleted | null> {
  const campaign = await svc.store.getCampaign(campaignId);
  if (campaign) return { campaign, deleted: false };
  const gone = await svc.store.getDeletedCampaign(campaignId);
  return gone && { campaign: gone.campaign, deleted: true };
}

/** A campaign's spaces at Antiphony are under Bardcast's DID or its linked Atmosphere Group's. */
const hostsCampaign = (campaign: Campaign, authority: string, appDid: string) =>
  authority === appDid || (campaign.groupDid !== undefined && authority === campaign.groupDid);

/** Whose private space with their DM this is, and in which campaign. Null if we don't know it. */
export async function whosePrivateSpace(svc: CoreServices, { authority, type, key }: SpaceParts): Promise<{ campaignId: string; did: string } | null> {
  const said = parseWhisperKey(key) ?? (await svc.store.findPrivateSpace(spaceUri({ authority, type, key })));
  if (said) return said;
  const whose = await svc.store.findSpaceKey(key);
  return whose?.campaignId ? { campaignId: whose.campaignId, did: whose.did } : null;
}

/**
 * Who may use one of a campaign's spaces in its DM's account, or null if this
 * isn't one. Bouncer is told this (use-cases/access-changes.ts), and
 * `checkSpaceAccess` answers from it for spaces made before Bouncer was asked.
 *
 *  - The campaign's: the DM and Bardcast itself read, and the DM and the party
 *    write. The party doesn't read: they hear answers through Bardcast, and any
 *    app one of them signs in to could otherwise download everyone's voice.
 *    Campaigns from before 2026-12-26 have secrets in it too, so don't open it to
 *    the party without leaving those out.
 *  - A player's private one: that player, while they're in the campaign, and the
 *    DM, both read and write. Bardcast reads it. Its address doesn't say who the
 *    player is, so the caller does, with `player`.
 *  - Either, once the campaign is deleted: nobody but Bardcast, which still reads.
 *    Antiphony looks at these every hour on Bardcast's pass (`recheckSpaces`), and
 *    the campaign may yet be brought back.
 */
export function whoMayUse({ campaign, deleted }: EvenIfDeleted, space: SpaceParts, appDid: string, player?: string): SpaceAccessList | null {
  // A road's is at Antiphony, under the same DID that stands in for its DM.
  if (campaign.road || space.authority !== campaign.dm) return null;
  if (deleted) return space.type === SpaceTypes.campaign || space.type === SpaceTypes.whisper ? { readers: [appDid], writers: [] } : null;
  if (space.type === SpaceTypes.campaign) {
    const party = campaign.party.map((uri) => uri.slice("at://".length));
    return { readers: [appDid, campaign.dm], writers: [campaign.dm, ...party] };
  }
  if (space.type !== SpaceTypes.whisper || !player) return null;
  const both = [campaign.dm, ...(campaignRole(campaign, player) === "member" ? [player] : [])];
  return { readers: [appDid, ...both], writers: both };
}

const asListed = (may: SpaceAccessList, did: string): SpaceAccess => ({ read: may.readers.includes(did), write: may.writers.includes(did) });

/**
 * Bardcast's answer, as the managing app of its spaces, to "may this account
 * read or write this space?" (`com.atproto.managedspace.checkAccess`).
 *
 *  - A campaign's spaces in its DM's account: `whoMayUse`. New ones name Bouncer
 *    as their managing app instead, where it's configured.
 *  - A campaign's space at Antiphony: its DM and its party, both read and write
 *    (the DM posts prompts; players post replies).
 *  - A player's space: that player alone.
 *  - A whisper space: that player, while they're in the campaign, and its DM.
 *  - Without `repo`, the host is asking about public reads. None of Bardcast's
 *    spaces is public.
 *  - Any of a deleted campaign's at Antiphony: nobody.
 *  - A space Bardcast isn't the authority of, or doesn't know: no access.
 *
 * Only a definite answer comes back as `{ read: false, write: false }`. A
 * failure (the store is down) throws, and the host reports that as
 * `UpstreamFailure`, which nobody takes for a loss of access.
 *
 * The space's authority itself never needs to ask here: hosts authorize it under
 * every policy. Bardcast writes as the authority (chapters, the narrator).
 *
 * `clientId` (the OAuth client the account is using) is not checked: any app a
 * member uses may read what the member may read. TODO(bardcast): decide whether
 * campaign audio is readable only through Bardcast's own client.
 *
 * At Antiphony, what only the DM may hear is never in the campaign's space
 * (`private-questions.ts`), so this rule can't let a member's own client read it.
 */
export async function checkSpaceAccess(
  svc: CoreServices,
  input: { space: SpaceParts; appDid: string; repo?: string; clientId?: string },
): Promise<SpaceAccess> {
  const { space, repo } = input;
  if (!repo) return NONE;

  switch (space.type) {
    case SpaceTypes.campaign: {
      const found = await campaignEvenIfDeleted(svc, space.key);
      if (!found) return NONE;
      const may = whoMayUse(found, space, input.appDid);
      if (may) return asListed(may, repo);
      const { campaign, deleted } = found;
      if (deleted || !hostsCampaign(campaign, space.authority, input.appDid)) return NONE;
      return campaignRole(campaign, repo) ? MEMBER : NONE;
    }
    case SpaceTypes.whisper: {
      const whisper = await whosePrivateSpace(svc, space);
      const found = whisper && (await campaignEvenIfDeleted(svc, whisper.campaignId));
      if (!found) return NONE;
      const may = whoMayUse(found, space, input.appDid, whisper.did);
      if (may) return asListed(may, repo);
      const { campaign, deleted } = found;
      if (deleted || !hostsCampaign(campaign, space.authority, input.appDid)) return NONE;
      const role = campaignRole(campaign, repo);
      return role === "dm" || (role === "member" && whisper.did === repo) ? MEMBER : NONE;
    }
    case SpaceTypes.player: {
      if (space.authority !== input.appDid) return NONE;
      // One made before addresses were random is the player's DID.
      if (space.key === repo) return MEMBER;
      const whose = await svc.store.findSpaceKey(space.key);
      return whose && !whose.campaignId && whose.did === repo ? MEMBER : NONE;
    }
    default:
      return NONE;
  }
}

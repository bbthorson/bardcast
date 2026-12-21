import type { AtgrpGroupSummary, Campaign } from "@bardcast/domain";
import type { CoreServices } from "../ports/index.js";
import { campaignRole } from "./space-access.js";

export type GroupUseCaseErrorCode = "unavailable" | "not_found" | "forbidden" | "invalid";

export class GroupUseCaseError extends Error {
  constructor(
    public readonly code: GroupUseCaseErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "GroupUseCaseError";
  }
}

/** Look up an Atmosphere Group's public metadata (`org.atgrp.about` + `org.atgrp.config`). */
export async function lookupGroup(
  svc: CoreServices,
  groupDid: `did:${string}`,
): Promise<AtgrpGroupSummary | null> {
  if (!svc.groupHost) {
    throw new GroupUseCaseError(
      "unavailable",
      "Atmosphere Groups integration is not enabled on this server.",
    );
  }
  return svc.groupHost.resolveGroup(groupDid);
}

/**
 * Link or unlink an Atmosphere Group DID (`org.atgrp.*`) to a campaign.
 * DM-only. State stays in the Store; the group DID becomes the table authority
 * for the campaign's modality space.
 */
export async function linkCampaignGroup(
  svc: CoreServices,
  input: {
    campaignId: string;
    actorDid: `did:${string}`;
    groupDid: `did:${string}` | null;
  },
): Promise<{ campaign: Campaign; group: AtgrpGroupSummary | null }> {
  const campaign = await svc.store.getCampaign(input.campaignId);
  if (!campaign) {
    throw new GroupUseCaseError("not_found", `Campaign ${input.campaignId} not found.`);
  }
  if (campaignRole(campaign, input.actorDid) !== "dm") {
    throw new GroupUseCaseError("forbidden", "Only the campaign DM can link an Atmosphere Group.");
  }

  let group: AtgrpGroupSummary | null = null;
  if (input.groupDid && svc.groupHost) {
    group = await svc.groupHost.resolveGroup(input.groupDid);
  }

  const next: Campaign = { ...campaign };
  if (input.groupDid === null) {
    delete next.groupDid;
  } else {
    next.groupDid = input.groupDid;
  }

  await svc.store.putCampaign(input.campaignId, next);
  return { campaign: next, group };
}

/**
 * Request membership in the campaign's linked Atmosphere Group and, when
 * immediately admitted (open group or redeemed invite), write the member's
 * `org.atgrp.confirmation` record into `org.atgrp.members/self`.
 */
export async function joinCampaignGroup(
  svc: CoreServices,
  input: {
    campaignId: string;
    playerDid: `did:${string}`;
  },
): Promise<{ groupDid: `did:${string}`; status: "joined" | "pending"; confirmationUri?: string }> {
  if (!svc.groupHost) {
    throw new GroupUseCaseError(
      "unavailable",
      "Atmosphere Groups integration is not enabled on this server.",
    );
  }

  const campaign = await svc.store.getCampaign(input.campaignId);
  if (!campaign) {
    throw new GroupUseCaseError("not_found", `Campaign ${input.campaignId} not found.`);
  }
  if (!campaignRole(campaign, input.playerDid)) {
    throw new GroupUseCaseError("forbidden", "Only members of this campaign can join its group.");
  }
  if (!campaign.groupDid) {
    throw new GroupUseCaseError("invalid", "This campaign is not linked to an Atmosphere Group.");
  }

  const groupDid = campaign.groupDid as `did:${string}`;
  const { status } = await svc.groupHost.requestJoin({
    playerDid: input.playerDid,
    groupDid,
  });

  if (status === "joined") {
    const confirmation = await svc.groupHost.confirmMembership({
      playerDid: input.playerDid,
      groupDid,
      now: svc.clock().toISOString(),
    });
    return { groupDid, status, confirmationUri: confirmation.uri };
  }

  return { groupDid, status };
}

/**
 * Leave the campaign's linked Atmosphere Group (`org.atgrp.leaveGroup`) and
 * delete the member's `org.atgrp.confirmation` record from `org.atgrp.members/self`.
 */
export async function leaveCampaignGroup(
  svc: CoreServices,
  input: {
    campaignId: string;
    playerDid: `did:${string}`;
  },
): Promise<{ groupDid: `did:${string}` }> {
  if (!svc.groupHost) {
    throw new GroupUseCaseError(
      "unavailable",
      "Atmosphere Groups integration is not enabled on this server.",
    );
  }

  const campaign = await svc.store.getCampaign(input.campaignId);
  if (!campaign) {
    throw new GroupUseCaseError("not_found", `Campaign ${input.campaignId} not found.`);
  }
  if (!campaignRole(campaign, input.playerDid)) {
    throw new GroupUseCaseError("forbidden", "Only members of this campaign can leave its group.");
  }
  if (!campaign.groupDid) {
    throw new GroupUseCaseError("invalid", "This campaign is not linked to an Atmosphere Group.");
  }

  const groupDid = campaign.groupDid as `did:${string}`;
  await svc.groupHost.leaveGroup({ playerDid: input.playerDid, groupDid });
  await svc.groupHost.removeConfirmation({ playerDid: input.playerDid, groupDid });
  return { groupDid };
}

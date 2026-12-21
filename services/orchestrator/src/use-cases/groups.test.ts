import { describe, expect, it, vi } from "vitest";
import { PwaEngagementChannel } from "@bardcast/engagement";
import { InMemoryStore } from "../adapters/in-memory-store.js";
import { StubAudioRenderer } from "../adapters/stub-audio-renderer.js";
import { StubDecisionModel } from "../adapters/stub-decision-model.js";
import { StubIdentityProvider } from "../adapters/stub-identity-provider.js";
import { StubNarrativeWriter } from "../adapters/stub-narrative-writer.js";
import { StubVoiceCloner } from "../adapters/stub-voice-cloner.js";
import type { AntiphonyGateway, CoreServices, GroupHostGateway } from "../ports/index.js";
import {
  GroupUseCaseError,
  joinCampaignGroup,
  leaveCampaignGroup,
  linkCampaignGroup,
  lookupGroup,
} from "./groups.js";

const DM = "did:plc:dm" as const;
const ALICE = "did:plc:alice" as const;
const STRANGER = "did:plc:stranger" as const;
const GROUP = "did:plc:tablegroup" as const;
const CAMPAIGN = "campaign.thornwood";

function makeServices(groupHost?: GroupHostGateway): CoreServices {
  const store = new InMemoryStore();
  return {
    store,
    antiphony: {} as AntiphonyGateway,
    narrative: new StubNarrativeWriter(),
    voice: new StubVoiceCloner(),
    audio: new StubAudioRenderer(),
    identity: new StubIdentityProvider(),
    decisions: new StubDecisionModel(),
    engagement: new PwaEngagementChannel({
      apiBaseUrl: "http://test",
      sendPush: async () => {},
      promptUrl: (p) => p,
    }),
    ...(groupHost ? { groupHost } : {}),
    clock: () => new Date("2026-12-15T00:00:00Z"),
  };
}

describe("Atmosphere Groups use-cases", () => {
  it("resolves group metadata through GroupHostGateway", async () => {
    const groupHost: GroupHostGateway = {
      resolveGroup: vi.fn().mockResolvedValue({
        did: GROUP,
        displayName: "Friday Night Table",
        joinPolicy: "approval",
      }),
      requestJoin: vi.fn(),
      cancelJoinRequest: vi.fn(),
      leaveGroup: vi.fn(),
      confirmMembership: vi.fn(),
      removeConfirmation: vi.fn(),
    };
    const svc = makeServices(groupHost);
    expect(await lookupGroup(svc, GROUP)).toEqual({
      did: GROUP,
      displayName: "Friday Night Table",
      joinPolicy: "approval",
    });
  });

  it("lets only the DM link and unlink an Atmosphere Group DID on a campaign", async () => {
    const svc = makeServices();
    await svc.store.putCampaign(CAMPAIGN, {
      title: "Thornwood",
      dm: DM,
      party: [`at://${ALICE}`],
      createdAt: "2026-12-15T00:00:00Z",
    });

    await expect(
      linkCampaignGroup(svc, { campaignId: CAMPAIGN, actorDid: ALICE, groupDid: GROUP }),
    ).rejects.toMatchObject({ name: "GroupUseCaseError", code: "forbidden" } satisfies Partial<GroupUseCaseError>);

    const linked = await linkCampaignGroup(svc, {
      campaignId: CAMPAIGN,
      actorDid: DM,
      groupDid: GROUP,
    });
    expect(linked.campaign.groupDid).toBe(GROUP);

    const unlinked = await linkCampaignGroup(svc, {
      campaignId: CAMPAIGN,
      actorDid: DM,
      groupDid: null,
    });
    expect(unlinked.campaign.groupDid).toBeUndefined();
  });

  it("requests join and writes confirmation when immediately admitted, and leaves cleanly", async () => {
    const groupHost: GroupHostGateway = {
      resolveGroup: vi.fn(),
      requestJoin: vi.fn().mockResolvedValue({ status: "joined" }),
      cancelJoinRequest: vi.fn(),
      leaveGroup: vi.fn().mockResolvedValue(undefined),
      confirmMembership: vi.fn().mockResolvedValue({
        uri: `at:space/${GROUP}/org.atgrp.members/self/${ALICE}/org.atgrp.confirmation/self`,
        cid: "bafyconfirm",
      }),
      removeConfirmation: vi.fn().mockResolvedValue(undefined),
    };
    const svc = makeServices(groupHost);
    await svc.store.putCampaign(CAMPAIGN, {
      title: "Thornwood",
      dm: DM,
      party: [`at://${ALICE}`],
      groupDid: GROUP,
      createdAt: "2026-12-15T00:00:00Z",
    });

    await expect(
      joinCampaignGroup(svc, { campaignId: CAMPAIGN, playerDid: STRANGER }),
    ).rejects.toMatchObject({ code: "forbidden" });

    const joined = await joinCampaignGroup(svc, { campaignId: CAMPAIGN, playerDid: ALICE });
    expect(joined).toEqual({
      groupDid: GROUP,
      status: "joined",
      confirmationUri: `at:space/${GROUP}/org.atgrp.members/self/${ALICE}/org.atgrp.confirmation/self`,
    });
    expect(groupHost.confirmMembership).toHaveBeenCalledTimes(1);

    await leaveCampaignGroup(svc, { campaignId: CAMPAIGN, playerDid: ALICE });
    expect(groupHost.leaveGroup).toHaveBeenCalledWith({ playerDid: ALICE, groupDid: GROUP });
    expect(groupHost.removeConfirmation).toHaveBeenCalledWith({ playerDid: ALICE, groupDid: GROUP });
  });
});

import { describe, expect, it } from "vitest";
import {
  ATGRP_POLICY_TYPE,
  AtgrpAbout,
  AtgrpConfig,
  AtgrpConfirmation,
  AtgrpMembership,
  AtgrpRoleId,
  AtgrpRoles,
  AtgrpSpacePolicy,
  AtgrpSpaces,
  Campaign,
  campaignGroupPolicy,
  groupMembersSpace,
  groupMetaSpace,
  userInboxSpace,
} from "./index.js";

describe("Atmosphere Groups (org.atgrp.*)", () => {
  it("validates role IDs using label-value syntax (min 3 chars)", () => {
    expect(AtgrpRoleId.safeParse(AtgrpRoles.admin).success).toBe(true);
    expect(AtgrpRoleId.safeParse(AtgrpRoles.member).success).toBe(true);
    expect(AtgrpRoleId.safeParse(AtgrpRoles.dungeonMaster).success).toBe(true);
    expect(AtgrpRoleId.safeParse("dm").success).toBe(false);
    expect(AtgrpRoleId.safeParse("Admin").success).toBe(false);
    expect(AtgrpRoleId.safeParse("-admin").success).toBe(false);
    expect(AtgrpRoleId.safeParse("admin-").success).toBe(false);
  });

  it("builds standard space keys for meta, members, and inbox", () => {
    expect(groupMetaSpace()).toEqual({ type: AtgrpSpaces.meta, skey: "self" });
    expect(groupMembersSpace()).toEqual({ type: AtgrpSpaces.members, skey: "self" });
    expect(userInboxSpace()).toEqual({ type: AtgrpSpaces.inbox, skey: "self" });
  });

  it("builds a valid default org.atgrp.policy for a campaign modality space", () => {
    const policy = campaignGroupPolicy();
    expect(AtgrpSpacePolicy.parse(policy)).toEqual({
      $type: ATGRP_POLICY_TYPE,
      roles: {
        admin: { read: true, write: true },
        member: { read: true, write: true },
      },
    });

    const custom = campaignGroupPolicy({
      memberRoles: [AtgrpRoles.admin, AtgrpRoles.dungeonMaster, "campaign-thornwood"],
      unlisted: true,
    });
    expect(AtgrpSpacePolicy.parse(custom)).toEqual({
      $type: ATGRP_POLICY_TYPE,
      roles: {
        admin: { read: true, write: true },
        "dungeon-master": { read: true, write: true },
        "campaign-thornwood": { read: true, write: true },
      },
      unlisted: true,
    });
  });

  it("validates about, config, membership, and confirmation records", () => {
    expect(AtgrpAbout.parse({ displayName: "Friday Night Table" })).toEqual({
      displayName: "Friday Night Table",
    });
    expect(AtgrpConfig.parse({})).toEqual({ joinPolicy: "invite" });
    expect(
      AtgrpMembership.parse({
        roles: [AtgrpRoles.member],
        createdAt: "2026-12-15T00:00:00Z",
      }).roles,
    ).toEqual(["member"]);
    expect(
      AtgrpConfirmation.parse({
        createdAt: "2026-12-15T00:00:00Z",
      }).createdAt,
    ).toBe("2026-12-15T00:00:00Z");
  });

  it("accepts optional groupDid on Campaign", () => {
    const c = Campaign.parse({
      title: "Thornwood",
      dm: "did:plc:dm",
      groupDid: "did:plc:table123",
      createdAt: "2026-12-15T00:00:00Z",
    });
    expect(c.groupDid).toBe("did:plc:table123");
  });
});

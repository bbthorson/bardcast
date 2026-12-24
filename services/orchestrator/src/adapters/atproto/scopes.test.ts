import { describe, expect, it } from "vitest";
import { ScopePermissions, SpacePermission } from "@atproto/oauth-scopes";
import {
  AtgrpCollections,
  AtgrpMethods,
  AtgrpSpaces,
  Collections,
  nsid,
  RpgActorCollections,
} from "@bardcast/domain";
import { BARDCAST_GROUP_SCOPE, BARDCAST_SCOPE } from "./scopes.js";

const TABLE = "did:plc:table";

describe("sign-in scopes", () => {
  it("are all scopes @atproto/oauth-scopes parses", () => {
    for (const token of `${BARDCAST_SCOPE} ${BARDCAST_GROUP_SCOPE}`.split(" ")) {
      if (token === "atproto") continue;
      expect(new ScopePermissions(token).scopes.size, token).toBe(1);
    }
  });

  it("let a player write their own character and opt-in rpg.actor stats", () => {
    const granted = new ScopePermissions(BARDCAST_SCOPE);
    for (const collection of [
      Collections.characterProfile,
      Collections.characterSheet,
      RpgActorCollections.stats,
    ]) {
      for (const action of ["create", "update", "delete"] as const) {
        expect(granted.allowsRepo({ collection, action }), `${action} ${collection}`).toBe(true);
      }
    }
    // The voice profile names the voice clone, and an account is public.
    expect(granted.allowsRepo({ collection: nsid("voice.profile"), action: "create" })).toBe(false);
    expect(granted.allowsRepo({ collection: Collections.campaign, action: "create" })).toBe(false);
    expect(granted.allowsRepo({ collection: RpgActorCollections.sprite, action: "create" })).toBe(false);
  });

  it("let a player request to join, cancel, and leave an Atmosphere Group on any group host", () => {
    const granted = new ScopePermissions(BARDCAST_GROUP_SCOPE);
    for (const lxm of [
      AtgrpMethods.requestJoin,
      AtgrpMethods.cancelJoinRequest,
      AtgrpMethods.leaveGroup,
    ]) {
      expect(granted.allowsRpc({ aud: "did:web:groups.example#atproto_pds", lxm }), lxm).toBe(true);
    }
    // Group-admin methods require a group-account OAuth session, not personal-account scopes.
    expect(
      granted.allowsRpc({ aud: "did:web:groups.example#atproto_pds", lxm: AtgrpMethods.listJoinRequests }),
    ).toBe(false);
  });

  it("let a player read a group's meta and members spaces and write only their confirmation", () => {
    const granted = new ScopePermissions(BARDCAST_GROUP_SCOPE);
    const meta = { spaceType: AtgrpSpaces.meta, spaceDid: TABLE, skey: "self" } as const;
    expect(granted.allowsSpace(meta, { action: "read" })).toBe(true);
    expect(granted.allowsSpace(meta, { action: "create", collection: AtgrpCollections.about })).toBe(false);

    const members = { spaceType: AtgrpSpaces.members, spaceDid: TABLE, skey: "self" } as const;
    expect(granted.allowsSpace(members, { action: "read" })).toBe(true);
    for (const action of ["create", "update", "delete"] as const) {
      expect(granted.allowsSpace(members, { action, collection: AtgrpCollections.confirmation })).toBe(true);
      expect(granted.allowsSpace(members, { action, collection: AtgrpCollections.membership })).toBe(false);
    }
    expect(granted.allowsSpace({ ...members, spaceType: "org.atgrp.other" }, { action: "read" })).toBe(false);
  });

  it("use the Spaces beta spelling: no named `type=` parameter", () => {
    expect(BARDCAST_GROUP_SCOPE).not.toMatch(/[?&]type=/);
    // The beta refuses the old name outright.
    expect(SpacePermission.fromString(`space?type=${AtgrpSpaces.members}&authority=*`)).toBeNull();
    expect(SpacePermission.fromString(`space?spaceType=${AtgrpSpaces.members}&authority=*`)).not.toBeNull();
  });
});

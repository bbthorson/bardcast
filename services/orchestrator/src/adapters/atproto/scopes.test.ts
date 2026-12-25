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
import { AUDIO_POST, BARDCAST_GROUP_SCOPE, BARDCAST_SCOPE, CAMPAIGN_HOST_SCOPE, CAMPAIGN_PLAYER_SCOPE, PLAYER_SPACE_SCOPE, PRIVATE_HOST_SCOPE, PRIVATE_PLAYER_SCOPE } from "./scopes.js";

const TABLE = "did:plc:table";

describe("sign-in scopes", () => {
  it("are all scopes @atproto/oauth-scopes parses", () => {
    for (const token of `${BARDCAST_SCOPE} ${PLAYER_SPACE_SCOPE} ${CAMPAIGN_PLAYER_SCOPE} ${CAMPAIGN_HOST_SCOPE} ${PRIVATE_PLAYER_SCOPE} ${PRIVATE_HOST_SCOPE} ${BARDCAST_GROUP_SCOPE}`.split(" ")) {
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

  it("let a player keep recordings in their own private space, and nothing else in any other", () => {
    expect(PLAYER_SPACE_SCOPE).not.toContain("authority=");
    // Which their PDS grants as their own.
    const granted = new ScopePermissions(PLAYER_SPACE_SCOPE.replace(/^(space:\S+)/, "$1&authority=did:plc:alice"));
    const theirs = { spaceType: "app.bardcast.space.player", spaceDid: "did:plc:alice", skey: "3k" } as const;
    expect(granted.allowsSpace(theirs, { action: "read" })).toBe(true);
    expect(granted.allowsSpace(theirs, { action: "create", collection: Collections.campaign as typeof AUDIO_POST })).toBe(false);
    expect(granted.allowsSpace({ ...theirs, spaceType: "app.bardcast.space.campaign" }, { action: "read" })).toBe(false);
    expect(granted.allowsSpace({ ...theirs, spaceDid: TABLE }, { action: "read" })).toBe(false);
    expect(PLAYER_SPACE_SCOPE).toContain(`collection=${AUDIO_POST}`);
    expect(granted.allowsBlob({ mime: "audio/webm" })).toBe(true);
    expect(granted.allowsBlob({ mime: "image/png" })).toBe(false);
    // Never public.
    expect(granted.allowsRepo({ collection: AUDIO_POST, action: "create" })).toBe(false);
  });

  it.each([
    ["to the table", CAMPAIGN_PLAYER_SCOPE, CAMPAIGN_HOST_SCOPE, "app.bardcast.space.campaign", "app.bardcast.space.whisper"],
    ["to the DM alone", PRIVATE_PLAYER_SCOPE, PRIVATE_HOST_SCOPE, "app.bardcast.space.whisper", "app.bardcast.space.campaign"],
  ] as const)("let a player save and delete what they say %s in any DM's campaign, and read none", (_, player, host, spaceType, other) => {
    const granted = new ScopePermissions(player);
    const campaign = { spaceType, spaceDid: TABLE, skey: "campaign.1a2b" } as const;
    expect(granted.allowsSpace({ ...campaign, spaceType: other }, { action: "create", collection: AUDIO_POST })).toBe(false);
    expect(granted.allowsSpace(campaign, { action: "create", collection: AUDIO_POST })).toBe(true);
    expect(granted.allowsSpace(campaign, { action: "delete", collection: AUDIO_POST })).toBe(true);
    expect(granted.allowsSpace(campaign, { action: "read" })).toBe(false);
    expect(granted.allowsSpace({ ...campaign, spaceType: "app.bardcast.space.player" }, { action: "create", collection: AUDIO_POST })).toBe(false);
    // A DM is asked to make campaigns' spaces in their own account, and nobody else's.
    expect(host).toContain("manage=create");
    expect(host).not.toContain("authority=");
    expect(player).not.toContain("manage=");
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

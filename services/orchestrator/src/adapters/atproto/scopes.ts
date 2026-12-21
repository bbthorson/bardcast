import {
  AtgrpCollections,
  AtgrpMethods,
  AtgrpSpaces,
  Collections,
  RpgActorCollections,
} from "@bardcast/domain";
import { pdsServesMethod, type ConditionalScope } from "@bbthorson/atproto-cf-auth/server";
import { RepoPermission, RpcPermission, SpacePermission } from "@atproto/oauth-scopes";

/**
 * What Bardcast asks a player's PDS for at sign-in.
 *
 * Built from the NSID constants, so they follow `NSID_ROOT` when the
 * placeholder is swapped, and printed by `@atproto/oauth-scopes` (0.6.0+)
 * rather than spelled by hand: the library writes each scope in its canonical
 * form, with the Spaces beta's parameter names (`spaceType`, not `type`), and
 * `scopes.test.ts` checks every one parses and grants what Bardcast
 * needs. Changing a scope asks every player to consent again at their next
 * sign-in.
 */

const ownRepo = (collection: string) =>
  new RepoPermission([collection as `${string}.${string}.${string}`], ["create", "update", "delete"]).toString();
const anyHost = (lxm: string) => new RpcPermission("*", [lxm as `${string}.${string}.${string}`]).toString();

/**
 * Asked at every sign-in: identity, plus writing the character into the
 * player's own repo (its profile, the chain of sheet versions, its voice
 * profile, and optional opt-in projection to `actor.rpg.stats`).
 */
export const BARDCAST_SCOPE = [
  "atproto",
  ownRepo(Collections.characterProfile),
  ownRepo(Collections.characterSheet),
  ownRepo(Collections.voiceProfile),
  ownRepo(RpgActorCollections.stats),
].join(" ");

/**
 * Whether the player's PDS serves spaces: a member reads a group's spaces with
 * a delegation token their own PDS mints. Grain gates its group scopes on the
 * same method (Antiphony specs/audio-service-and-groups.md).
 */
const servesSpaces = pdsServesMethod("com.atproto.space.getDelegationToken");

/**
 * Tables as Atmosphere Groups (`org.atgrp.*`, https://tangled.org/atmospheregroups.org/spec),
 * asked for only on a PDS that serves spaces: a space scope asked of one that
 * doesn't fails the whole sign-in, and a player whose PDS can't hold a table's
 * spaces can't take part in one anyway.
 *
 *  - Personal member actions on any group host, with service auth the player's
 *    PDS mints (`aud=*`): requesting to join (`org.atgrp.requestJoin`),
 *    cancelling a pending request (`org.atgrp.cancelJoinRequest`), and leaving
 *    (`org.atgrp.leaveGroup`). Creating a group (`prompt=create`) and creating
 *    modality spaces (`com.atproto.space.createSpace`) use a group-account OAuth
 *    session on the group host rather than personal-account RPC scopes.
 *  - Reading a group's `org.atgrp.meta/self` space (so private groups' name
 *    and config can be displayed to members).
 *  - The player's half of membership: reading any group's `org.atgrp.members/self`
 *    space and writing only their own `org.atgrp.confirmation` record there.
 *
 * TODO(bardcast): add the campaign and player space scopes
 * (`space:${SpaceTypes.campaign}?…`, `space:${SpaceTypes.player}?…`) once the
 * `app.bardcast.space.*` type lexicons are published (with `_lexicon` DNS TXT
 * records on `bardcast.app`). A PDS has to resolve a space type's lexicon to
 * grant a scope for it, so asking before publishing would fail sign-in on
 * exactly the PDSes that serve spaces. Build them with `SpacePermission` like
 * the members scope below, and declare the space types with `title` (not `name`)
 * (docs/spaces-beta-readiness.md).
 */
export const BARDCAST_CONDITIONAL_SCOPES: ConditionalScope[] = [
  {
    scope: [
      anyHost(AtgrpMethods.requestJoin),
      anyHost(AtgrpMethods.cancelJoinRequest),
      anyHost(AtgrpMethods.leaveGroup),
      new SpacePermission("*", AtgrpSpaces.meta, "self", undefined, ["read"], undefined).toString(),
      new SpacePermission(
        "*",
        AtgrpSpaces.members,
        "self",
        [AtgrpCollections.confirmation],
        ["read", "create", "update", "delete"],
        undefined,
      ).toString(),
    ].join(" "),
    when: servesSpaces,
  },
];

import {
  AtgrpCollections,
  AtgrpMethods,
  AtgrpSpaces,
  Collections,
  RpgActorCollections,
  SpaceTypes,
} from "@bardcast/domain";
import { BlobPermission, RepoPermission, RpcPermission } from "@atproto/oauth-scopes";
import { spaceScope } from "@bbthorson/atproto-cf-auth/spaces";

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
 * player's own repo (its profile, the chain of sheet versions, and the
 * optional opt-in copy to `actor.rpg.stats`). Not the voice profile: it names
 * the voice clone, and an account is public.
 */
export const BARDCAST_SCOPE = [
  "atproto",
  ownRepo(Collections.characterProfile),
  ownRepo(Collections.characterSheet),
  ownRepo(RpgActorCollections.stats),
].join(" ");

/** What a recording is saved as: Antiphony's record, which it can read and transcribe. */
export const AUDIO_POST = "dev.antiphony.audio.post";

/**
 * The player's own private space, for what they say while making a character:
 * making it, and saving, reading and deleting recordings there. Asked at every
 * sign-in with no `when` test: a provider without spaces refuses with
 * `invalid_scope`, and the sign-in is asked again without. Don't gate it on
 * `pdsServesMethod`, which Bluesky's PDS always fails. Naming the collection
 * means the space type needn't be published first.
 */
export const PLAYER_SPACE_SCOPE = [
  spaceScope({ type: SpaceTypes.player, collections: [AUDIO_POST], actions: ["read", "create", "delete"], manage: ["create"] }),
  new BlobPermission(["audio/*"]).toString(),
].join(" ");

/**
 * What a player says in a campaign: saving their answers in its space, whoever's
 * account that's in, and deleting them again. Not reading: only the DM and
 * Bardcast may (use-cases/space-access.ts). Asked like `PLAYER_SPACE_SCOPE`.
 */
export const CAMPAIGN_PLAYER_SCOPE = [
  spaceScope({ type: SpaceTypes.campaign, authority: "*", collections: [AUDIO_POST], actions: ["create", "delete"] }),
  new BlobPermission(["audio/*"]).toString(),
].join(" ");

/**
 * Making a campaign's space in the DM's own account. Asked only
 * of people who may host (use-cases/hosts.ts), at their next sign-in.
 */
export const CAMPAIGN_HOST_SCOPE = spaceScope({ type: SpaceTypes.campaign, collections: [AUDIO_POST], actions: ["read"], manage: ["create"] });

/**
 * Tables as Atmosphere Groups (`org.atgrp.*`, https://tangled.org/atmospheregroups.org/spec).
 * Never asked at an ordinary sign-in: no screen uses groups yet, and nobody
 * should be asked for a permission they have no use for. Declared here so the
 * client metadata allows it, then asked of one player when they join a group.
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
 * TODO(bardcast): when a screen for groups is built, send the player through
 * `auth.authorize(request, { handle, extraScope: BARDCAST_GROUP_SCOPE })` first.
 * Until then the group routes answer `scope_missing`.
 */
export const BARDCAST_GROUP_SCOPE = [
  anyHost(AtgrpMethods.requestJoin),
  anyHost(AtgrpMethods.cancelJoinRequest),
  anyHost(AtgrpMethods.leaveGroup),
  spaceScope({ type: AtgrpSpaces.meta, authority: "*", key: "self", actions: ["read"] }),
  spaceScope({
    type: AtgrpSpaces.members,
    authority: "*",
    key: "self",
    collections: [AtgrpCollections.confirmation],
    actions: ["read", "create", "update", "delete"],
  }),
].join(" ");

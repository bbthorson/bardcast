import { SpaceTypes } from "./nsid.js";
import { parseSpaceRecordUri } from "./space-uri.js";

/**
 * Where Bardcast keeps audio on Antiphony: an atproto space (antiphony
 * specs/spaces.md). Bardcast's DID is every space's authority, so a space is
 * named by its type and key alone. Audio in a space is private: Antiphony plays
 * it only from signed links that expire within the hour.
 *
 * The type and key are sealed into every URI in the space, so neither may
 * change once a recording is kept. The helpers below are the only place they
 * are decided.
 */
export interface SpaceKey {
  /** An NSID from `SpaceTypes`. */
  type: string;
  /** atproto record-key syntax. A DID or a local id (`campaign.thornwood`) is valid. */
  skey: string;
}

/** A campaign's space: the party's prompts and replies. Keyed by the campaign's stable local id. */
export function campaignSpace(campaignId: string): SpaceKey {
  return { type: SpaceTypes.campaign, skey: campaignId };
}

/**
 * One player's recordings from making a character, at Antiphony: the narrator's
 * questions, and their answers if their own account can't keep them.
 *
 * An address never says whose a space is, so `random` is a new UUID, here and in
 * `whisperSpace`, and Bardcast keeps whose each one is: `Store.claimSpaceKey` for
 * those at Antiphony, and `Store.claimPrivateSpace` for those in DMs' accounts.
 */
export function playerSpace(random: string): SpaceKey {
  return { type: SpaceTypes.player, skey: random };
}

/** What passes between one player and the DM of one campaign: secrets, and questions only the DM hears answers to. */
export function whisperSpace(random: string): SpaceKey {
  return { type: SpaceTypes.whisper, skey: random };
}

/** What a group's characters say at the fire, for whoever has an invite to it. */
export function fireSpace(random: string): SpaceKey {
  return { type: SpaceTypes.fire, skey: random };
}

/** The space a post is in, which is where replies to it go. */
export function spaceOfPost(uri: string): SpaceKey {
  const at = parseSpaceRecordUri(uri);
  if (!at) throw new Error("not a post in a space");
  return { type: at.type, skey: at.key };
}

/** The campaign and player a whisper space's skey names, or null if it doesn't say. Only ones made before addresses were random do. */
export function parseWhisperKey(skey: string): { campaignId: string; did: `did:${string}` } | null {
  const at = skey.indexOf(":did:");
  if (at <= 0) return null;
  return { campaignId: skey.slice(0, at), did: skey.slice(at + 1) as `did:${string}` };
}

/**
 * Bardcast as a managing app (`com.atproto.managedspace.policy`): the service
 * in Bardcast's DID document that answers `com.atproto.managedspace.checkAccess`
 * for the spaces it manages. A space host reads `managingApp`
 * (`{did}#{serviceId}`) off the space's policy, resolves the service's endpoint
 * from that DID document, and signs its call with `aud` set to the same string.
 *
 * Published by the Worker at `/.well-known/did.json` as
 * `{ id: "#bardcast_spaces", type: "BardcastManagingApp", serviceEndpoint: "{origin}" }`
 * when `BARDCAST_DID` is set (`docs/spaces-beta-readiness.md`).
 */
export const MANAGING_APP_SERVICE_ID = "bardcast_spaces";

/** The `managingApp` reference for Bardcast under `appDid`: `{appDid}#bardcast_spaces`. */
export function managingAppRef(appDid: string): string {
  return `${appDid}#${MANAGING_APP_SERVICE_ID}`;
}

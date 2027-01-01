import { SpaceTypes } from "./nsid.js";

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
 * Session zero with one player, at Antiphony: the narrator's questions, and
 * their recordings if their own account can't keep them. Keyed by their DID.
 */
export function playerSpace(did: `did:${string}`): SpaceKey {
  return { type: SpaceTypes.player, skey: did };
}

/** What passes between one player and the DM of one campaign, at Antiphony: secrets, and questions only the DM hears answers to. */
export function whisperSpace(campaignId: string, did: `did:${string}`): SpaceKey {
  return { type: SpaceTypes.whisper, skey: `${campaignId}:${did}` };
}

/**
 * The same, in the DM's account. An address never says whose a space is, so this
 * one is random (`random` is a new UUID), and Bardcast keeps whose each one is
 * (`Store.findPrivateSpace`).
 */
export function newPrivateSpace(random: string): SpaceKey {
  return { type: SpaceTypes.whisper, skey: random };
}

/** The campaign and player a whisper space's skey names, or null if it doesn't say. Those at Antiphony do, and so do the ones made in DMs' accounts before 2027. */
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

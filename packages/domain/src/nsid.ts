/**
 * The single source of truth for the AT-Protocol lexicon namespace.
 *
 * `app.bardcast` is the canonical reverse-DNS namespace for `bardcast.app`.
 * Everything else derives from this constant.
 *
 * See README.md "NSID namespace" and
 * supper_club_secrets/protocol/ARCHITECTURE.md §5.
 */
export const NSID_ROOT = "app.bardcast" as const;

/** Build a fully-qualified NSID under the Bardcast root, e.g. nsid("character.profile"). */
export function nsid(suffix: string): string {
  return `${NSID_ROOT}.${suffix}`;
}

/** The record collections Bardcast reads and writes. */
export const Collections = {
  characterProfile: nsid("character.profile"),
  characterSheet: nsid("character.sheet"),
  characterStateEvent: nsid("character.stateEvent"),
  campaign: nsid("campaign.campaign"),
  campaignSeat: nsid("campaign.seat"),
  campaignAction: nsid("campaign.action"),
  chapter: nsid("campaign.chapter"),
} as const;

/**
 * The atproto space types Bardcast creates on Antiphony (antiphony
 * specs/spaces.md). A space type is sealed into every URI in the space, so
 * swap NSID_ROOT before the first kept one.
 */
export const SpaceTypes = {
  /**
   * One per campaign; skey: the campaign's stable local id (`campaign.thornwood`).
   * In the DM's account, where the party's answers and secrets are saved, each
   * in its player's own account, and only the DM and Bardcast may read them.
   * Also at Antiphony under Bardcast's DID, which holds the questions the party
   * hears answers to, the chapters, and the answers of anyone whose account can't.
   */
  campaign: nsid("space.campaign"),
  /**
   * One per player. Private: that player only. In their own account, where they
   * are its authority and it holds what they say while making a character. Also
   * at Antiphony under Bardcast's DID (skey: the player's DID), which holds the
   * narrator's questions, and the recordings of anyone whose account can't.
   */
  player: nsid("space.player"),
  /**
   * One per player per campaign; skey: `{campaignId}:{did}`. Private: that
   * player and the campaign's DM. Holds the secrets they tell the DM and what
   * the DM asks them alone.
   */
  whisper: nsid("space.whisper"),
} as const;

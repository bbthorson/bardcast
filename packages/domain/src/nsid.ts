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
   * Only what the whole table may hear. In the DM's account, with the DM's
   * questions and the party's answers, each in its author's own account; the DM
   * and Bardcast may read it. Also at Antiphony under Bardcast's DID, which
   * holds the chapters, and whatever someone's account can't.
   */
  campaign: nsid("space.campaign"),
  /**
   * One per player. Private: that player only. In their own account, where they
   * are its authority and it holds what they say while making a character. Also
   * at Antiphony under Bardcast's DID (skey: random), which holds the
   * narrator's questions, and the recordings of anyone whose account can't.
   */
  player: nsid("space.player"),
  /**
   * One per player per campaign. Private: that
   * player and the campaign's DM. Holds the secrets they tell the DM, what the
   * DM asks them alone, and their answers that only the DM hears. In the DM's
   * account, or at Antiphony under Bardcast's DID when it can't be. skey: random.
   */
  whisper: nsid("space.whisper"),
  /**
   * One per group of friends: what their characters say to whoever joins next.
   * Anyone with an invite hears it, through Bardcast. Only at Antiphony, under
   * Bardcast's DID. skey: random.
   */
  fire: nsid("space.fire"),
} as const;

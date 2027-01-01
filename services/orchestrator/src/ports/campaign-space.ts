/**
 * A campaign's spaces in its DM's account: one for what the whole table may
 * hear, and a private one for each player and the DM. People save what they say
 * in them, each in their own account (`PlayerSpace.save`). The DM's PDS asks Bardcast who may come in
 * (use-cases/space-access.ts), and Bardcast comes in as itself.
 */
export interface CampaignSpaces {
  /**
   * Make the campaign's space, or find the one there is. With `player`, make a
   * new private one for them, whose address doesn't say who it's for. Returns its URI, or null
   * when the DM's account can't have one: they're signed out, haven't been
   * asked yet, or their provider has no spaces. Throws `PlayerRepoError`.
   */
  open(input: { dm: string; campaignId: string; player?: string }): Promise<string | null>;
  /** Bardcast's own pass to read one of them, good for a minute and one use. Nobody need be signed in. */
  pass(space: string): Promise<string>;
}

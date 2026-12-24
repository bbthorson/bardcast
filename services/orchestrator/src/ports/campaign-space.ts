/**
 * A campaign's private space in its DM's account. Players save their answers
 * in it, each in their own account (`PlayerSpace.save`). Only the DM and
 * Bardcast may read it: the DM's PDS asks Bardcast who may come in
 * (use-cases/space-access.ts), and Bardcast comes in as itself.
 */
export interface CampaignSpaces {
  /**
   * Make the campaign's space, or find the one it has. Returns its URI, or null
   * when the DM's account can't have one: they're signed out, haven't been
   * asked yet, or their provider has no spaces. Throws `PlayerRepoError`.
   */
  open(input: { dm: string; campaignId: string }): Promise<string | null>;
  /** Bardcast's own pass to read a campaign's space, good for a minute and one use. Nobody need be signed in. */
  pass(space: string): Promise<string>;
}

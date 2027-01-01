/** Who may read a space, and who may write in it, by DID. Neither implies the other. */
export interface SpaceAccessList {
  readers: string[];
  writers: string[];
}

/**
 * Bouncer, the managing app of a campaign's spaces in its DM's account: their
 * PDS asks it who may come in, and it answers from what we last told it. Who
 * that is stays ours to say (use-cases/space-access.ts).
 */
export interface SpacePolicies {
  /** Who may read and who may write one space, replacing whatever was there. */
  put(space: string, may: SpaceAccessList): Promise<void>;
  /** Forget a space for good: from then on Bouncer lets nobody in, Bardcast included. One it doesn't know is fine. */
  delete(space: string): Promise<void>;
}

import type { StrongRef } from "@bardcast/domain";

export type PlayerRepoErrorCode = "unauthorized" | "scope_missing" | "upstream";

export class PlayerRepoError extends Error {
  constructor(
    /** The first two wait for the player to sign in again; `upstream` may work by itself later. */
    readonly code: PlayerRepoErrorCode,
    /** Never what the record said: it's reported to whoever runs Bardcast. */
    message: string,
  ) {
    super(message);
    this.name = "PlayerRepoError";
  }
}

/** Writes Bardcast's records to a player's own account, where they're public. Throws `PlayerRepoError`. */
export interface PlayerRepo {
  /** Writing the same record twice changes nothing, so a write that may have landed can be tried again. */
  putRecord(input: { did: string; collection: string; rkey: string; record: Record<string, unknown> }): Promise<StrongRef>;
}

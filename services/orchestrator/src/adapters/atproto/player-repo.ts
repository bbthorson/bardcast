import type { StrongRef } from "@bardcast/domain";
import { PlayerRepoError, type PlayerRepo } from "../../ports/player-repo.js";
import { putRecord, PutRecordError, type OAuthSessionLike } from "./put-record.js";

/** Writes to the player's PDS with their own sign-in session, which outlives their visit. */
export class AtprotoPlayerRepo implements PlayerRepo {
  constructor(private readonly config: { restoreSession: (did: string) => Promise<OAuthSessionLike | null> }) {}

  async putRecord({ did, ...input }: Parameters<PlayerRepo["putRecord"]>[0]): Promise<StrongRef> {
    const session = await this.config.restoreSession(did);
    if (!session) throw new PlayerRepoError("unauthorized", "no session to write with");
    try {
      const { uri, cid } = await putRecord(session, { repo: did, ...input });
      return { uri, cid };
    } catch (err) {
      if (err instanceof PutRecordError) throw new PlayerRepoError(err.code, `the PDS answered ${err.status} ${err.error ?? ""}`.trim());
      throw new PlayerRepoError("upstream", `couldn't reach the PDS (${err instanceof Error ? err.name : "unknown"})`);
    }
  }
}

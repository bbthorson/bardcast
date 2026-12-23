import { RpgActorCollections } from "@bardcast/domain";
import { RpgActorWriteError, type RpgActorWriteResult, type RpgActorWriter } from "../../ports/rpg-actor-writer.js";
import { putRecord, PutRecordError, type OAuthSessionLike } from "./put-record.js";

export interface AtprotoRpgActorWriterConfig {
  /** Restore the player's authenticated AT Protocol OAuth session for PDS writes. */
  restoreSession: (did: string) => Promise<OAuthSessionLike | null>;
}

/**
 * Writes per-system `actor.rpg.stats/<system>` records to a player's own PDS
 * via their signed-in AT Protocol OAuth session (`com.atproto.repo.putRecord`).
 */
export class AtprotoRpgActorWriter implements RpgActorWriter {
  constructor(private readonly config: AtprotoRpgActorWriterConfig) {}

  async putSystemStats(input: {
    did: `did:${string}`;
    system: string;
    data: Record<string, unknown>;
    now: string;
  }): Promise<RpgActorWriteResult> {
    const session = await this.config.restoreSession(input.did);
    if (!session) {
      throw new RpgActorWriteError(
        "unauthorized",
        "Sign in with your AT Protocol account to sync to rpg.actor.",
      );
    }

    // Preserve existing createdAt when updating an existing per-system stats record.
    let existingCreatedAt: string | undefined;
    try {
      const qs = new URLSearchParams({
        repo: input.did,
        collection: RpgActorCollections.stats,
        rkey: input.system,
      });
      const existing = await session.fetchHandler(`/xrpc/com.atproto.repo.getRecord?${qs}`, {
        method: "GET",
        headers: { Accept: "application/json" },
      });
      if (existing.ok) {
        const body = (await existing.json()) as { value?: { createdAt?: unknown } };
        if (typeof body.value?.createdAt === "string") {
          existingCreatedAt = body.value.createdAt;
        }
      }
    } catch {
      // Ignore read errors; fall back to `now` for createdAt.
    }

    const record = {
      $type: RpgActorCollections.stats,
      system: input.system,
      data: input.data,
      createdAt: existingCreatedAt ?? input.now,
      updatedAt: input.now,
    };

    try {
      const { uri, cid } = await putRecord(session, { repo: input.did, collection: RpgActorCollections.stats, rkey: input.system, record });
      return { uri, cid, system: input.system };
    } catch (err) {
      if (!(err instanceof PutRecordError)) throw err;
      throw new RpgActorWriteError(
        err.code,
        err.code === "unauthorized"
          ? "Your AT Protocol session expired; sign in again."
          : err.code === "scope_missing"
            ? "Sign out and back in to grant permission to write actor.rpg.stats on your PDS."
            : err.message,
      );
    }
  }
}

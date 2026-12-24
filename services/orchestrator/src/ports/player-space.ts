import type { StrongRef } from "@bardcast/domain";

/**
 * A player's own private space, on their own account: they are its authority,
 * and nobody reads it without their say-so. Private, not encrypted: their
 * provider, and any app they let in, can read it. Throws `PlayerRepoError`.
 */
export interface PlayerSpace {
  /**
   * Save a recording there, making the space if they have none. Null when their
   * account can't take it: they're signed out, haven't been asked yet, or their
   * provider has no spaces.
   */
  save(input: { did: string; audio: Blob; /** What they were answering. */ title: string; text?: string }): Promise<StrongRef | null>;
  /** Take a recording out of it, sound and all. One that's already gone is fine. */
  remove(input: { did: string; uri: string }): Promise<void>;
  /** A pass to read the space, good for about a minute and one use. */
  pass(input: { did: string; space: string }): Promise<string>;
}

/**
 * Antiphony's half: it reads a recording from the player's space on a pass,
 * keeps a working copy, and transcribes it.
 */
export interface SpaceRecordings {
  /** Read it from their account and start transcribing. */
  take(input: { uri: string; cid: string; pass: string }): Promise<void>;
  /** What Antiphony has of it, or null once it has nothing. `audioUrl` expires within the hour: never store it. */
  read(uri: string): Promise<SpaceRecording | null>;
  /** Drop Antiphony's copy and the transcript. */
  forget(uri: string): Promise<void>;
  /** The players' spaces it holds recordings from. */
  spaces(): Promise<string[]>;
  /** Look again at what's in a space, dropping what the player has deleted. */
  recheck(input: { space: string; pass: string }): Promise<void>;
}

export interface SpaceRecording {
  audioUrl?: string;
  transcript?: string;
  transcription?: "pending" | "ready" | "failed" | "skipped";
}

import type { StrongRef } from "@bardcast/domain";

/**
 * The recordings in a player's own account: in a private space of their own,
 * where they are its authority and nobody reads it without their say-so, or in
 * one of a campaign's (`CampaignSpaces`). Private, not encrypted: their provider, and
 * any app they let in, can read them. Throws `PlayerRepoError`.
 */
export interface PlayerSpace {
  /**
   * Save a recording, or without `audio` a question somebody typed, in `space`
   * (one of a campaign's), or in their own space, making it if they
   * have none. Null when their account can't take it: they're signed out,
   * haven't been asked yet, or their provider has no spaces.
   *
   * Their provider doesn't ask before saving into someone else's space, so the
   * caller checks that they're in the campaign.
   */
  save(input: {
    did: string;
    audio?: Blob;
    /** The question, asked or answered. */
    title: string;
    text?: string;
    space?: string;
    /** The question's own record, if it's in an account too. */
    answers?: StrongRef;
  }): Promise<StrongRef | null>;
  /** Take a recording out of their account, sound and all. One that's already gone is fine. */
  remove(input: { did: string; uri: string }): Promise<void>;
  /** A pass to read their own space, good for about a minute and one use. */
  pass(input: { did: string; space: string }): Promise<string>;
}

/**
 * Antiphony's half: it reads a recording from the player's account on a pass,
 * keeps a working copy, and transcribes it.
 */
export interface SpaceRecordings {
  /** Read it from their account and start transcribing. */
  take(input: { uri: string; cid: string; pass: string }): Promise<void>;
  /** What Antiphony has of it, or null once it has nothing. `audioUrl` expires within the hour: never store it. */
  read(uri: string): Promise<SpaceRecording | null>;
  /** Drop Antiphony's copy and the transcript. */
  forget(uri: string): Promise<void>;
  /** Some of the recordings it has from one space, up to a hundred. None once it's forgotten them all. */
  copiesIn(space: string): Promise<string[]>;
  /** The players' and campaigns' spaces it holds recordings from. */
  spaces(): Promise<string[]>;
  /** Look again at what's in a space, dropping what a player has deleted. */
  recheck(input: { space: string; pass: string }): Promise<void>;
}

export interface SpaceRecording {
  audioUrl?: string;
  transcript?: string;
  transcription?: "pending" | "ready" | "failed" | "skipped";
}

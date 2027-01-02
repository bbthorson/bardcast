import type { AtUri, SpaceKey } from "@bardcast/domain";

/** Whose DID a post carries in its space URI's author segment (Antiphony 0.10.1+). */
export type SpaceAuthor = "authority" | "actor";

/** Error raised by the Antiphony gateway (wraps `@phonicfactory/antiphony-client`'s `AntiphonyClientError` and domain placement guards). */
export class AntiphonyError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "AntiphonyError";
  }
}

/** A prompt (a post with no reply), as the loop consumes it. */
export interface AntiphonyPrompt {
  /** at:// or at:space/ uri. The authority is Bardcast's app DID; in a space the author segment is per `spaceAuthor`. */
  uri: string;
  /** The stored record's CID. Keep it with `uri`: every reply must name it. */
  cid: string;
  /** Storage id (rkey) — the id thread queries are keyed on; = last uri segment. */
  postId: string;
  title?: string;
  audioUrl?: string;
  createdAt: string;
}

/** A reply (a post whose `reply.root` is the prompt), as the loop consumes it. */
export interface AntiphonyReply {
  uri: string;
  cid: string;
  /** at:// or at:space/ uri of the prompt this answers. */
  promptUri: string;
  /** The authoring player: Antiphony's authorId (Bardcast asserts the DID). */
  author: string;
  authorDid?: string;
  audioUrl?: string;
  transcript?: string;
  /**
   * Where Antiphony is with the transcript. Absent means nobody has asked for
   * one: Antiphony transcribes only the posts it's asked to.
   */
  transcription?: "pending" | "ready" | "failed" | "skipped";
  createdAt: string;
}

/**
 * The loop's view of the Antiphony engine. Wraps `@phonicfactory/antiphony-client` so
 * use-cases depend on this small interface, not the concrete XRPC client —
 * keeps them unit-testable and the engine swappable.
 *
 * `actingDid` is the player the post is attributed to: Antiphony stamps it onto
 * the record's `authorDid` (via the acting-actor headers). A prompt is authored
 * by the DM; every post is tied to a DID.
 *
 * Every post names whose it is (`spaceAuthor`; docs/integration-with-core.md):
 * `actor` for a member's own record, so the URI carries the acting DID and the
 * record can later move to their own repo; `authority` for what Bardcast itself
 * writes, such as the narrator's questions. It's sealed into the URI, so each
 * call site chooses it explicitly.
 *
 * Every recording lives in a space (antiphony specs/spaces.md): a campaign's
 * prompts and replies in `campaignSpace`, what one player and the DM say alone in
 * `whisperSpace`, a player's creation recordings in `playerSpace`. Audio in a space plays only from signed links that expire
 * within the hour, so an `audioUrl` read here is used at once, never stored.
 */
export interface AntiphonyGateway {
  /**
   * Make sure a space exists before anything is posted into it. Idempotent,
   * so it is safe to call before every write.
   */
  ensureSpace(space: SpaceKey): Promise<void>;
  /**
   * Publish a prompt into `space`. Its replies land in the same space. `audio`,
   * when given, is the prompt spoken aloud (the narrator's voiced question in
   * session zero), uploaded into the same space.
   */
  createPrompt(input: {
    title: string;
    scene?: string;
    audio?: Blob;
    actingDid: `did:${string}`;
    space: SpaceKey;
    spaceAuthor: SpaceAuthor;
  }): Promise<AntiphonyPrompt>;
  listReplies(promptUri: AtUri): Promise<AntiphonyReply[]>;
  /**
   * Ask Antiphony to transcribe a reply that was posted without asking.
   * `createReply` always asks, so this is for recordings made before it did.
   * Only the reply's author may ask, so `actingDid` is theirs.
   */
  requestTranscript(input: { replyUri: AtUri; actingDid: `did:${string}` }): Promise<void>;
  /**
   * A fresh playback link for a post's audio, or undefined if it has none. In
   * a space the link is signed and expires within the hour: hand it straight
   * to whoever plays it, never store it.
   */
  playbackUrl(postUri: AtUri): Promise<string | undefined>;
  /**
   * The recording itself, for passing on to somebody who mustn't be told where it
   * is. `range` is the part their player asked for. Null if there isn't one.
   */
  recording(postUri: AtUri, range?: string): Promise<Response | null>;
  /**
   * Reply to a prompt. The reply, and its audio, go in the prompt's space,
   * which the caller names (`campaignSpace`, `spaceOfPost`).
   * `promptCid` is the prompt's real CID (`AntiphonyPrompt.cid`, stored on the
   * Prompt as `antiphonyPromptCid`): it is sealed into the reply, and Antiphony
   * refuses one that doesn't match (`REPLY_CID_MISMATCH`). Asks for the reply to
   * be transcribed, which happens later. Returns the reply's uri.
   */
  createReply(input: {
    promptUri: AtUri;
    promptCid: string;
    /** The prompt's space. Antiphony refuses a reply whose audio is stored elsewhere. */
    space: SpaceKey;
    audioBlob: Blob;
    actingDid: `did:${string}`;
    spaceAuthor: SpaceAuthor;
    text?: string;
  }): Promise<string>;
  /** Delete a reply, its audio and its transcript, for good. One that's already gone is fine. */
  deleteReply(replyUri: AtUri): Promise<void>;
  /** Everything posted as this person's that isn't a reply, in any campaign. */
  listPrompts(actingDid: string): Promise<AtUri[]>;
  /**
   * Delete a prompt and every reply to it, with their audio and transcripts, for
   * good. False if there's more to delete: ask again. One that's already gone is fine.
   */
  deletePrompt(promptUri: AtUri): Promise<boolean>;
  /** Delete an empty space. False if there's no such space. Fails if anything is still in it. */
  deleteSpace(space: SpaceKey): Promise<boolean>;
}

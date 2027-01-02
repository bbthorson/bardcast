import type { ScriptLine } from "@bardcast/domain";

/** Per-speaker voice configuration. Callers may pass a bare voiceId string or this full spec. */
export interface VoiceSpec {
  voiceId: string;
  modelId?: string | undefined;
  stability?: number | undefined;
  similarityBoost?: number | undefined;
}

/** Pluggable per-segment cache keyed by deterministic content hash. */
export interface SegmentCache {
  get(key: string): Promise<Uint8Array | null>;
  set(key: string, audio: Uint8Array): Promise<void>;
}

/** Silence durations (in milliseconds) inserted between stitched segments. */
export interface PauseConfig {
  /** Pause between consecutive spoken segments inside the same paragraph (e.g. dialogue -> tag). */
  turnMs?: number | undefined;
  /** Pause when moving to a new paragraph. */
  paragraphMs?: number | undefined;
  /** Pause for an unspoken scene break (e.g. `---`). */
  sceneBreakMs?: number | undefined;
}

export interface RenderChapterInput {
  transcript: string;
  script?: ScriptLine[] | undefined;
  /** Maps a character id to a voiceId string or full VoiceSpec. */
  voices: Record<string, string | VoiceSpec>;
  /** Voice/model for the DM-narrator portions. */
  narratorVoiceRef?: string | VoiceSpec | undefined;
  /** Campaign and chapter ids, used to derive a deterministic R2 key when audio storage is mounted. */
  campaignId?: string | undefined;
  chapterId?: string | undefined;
  /** Optional IPA pronunciation map (word/phrase -> IPA in slashes, e.g. { "Lavande": "/la.vɑ̃d/" }). */
  pronunciations?: Record<string, string> | undefined;
  /** Optional speaker register hints (e.g. chapter frontmatter `registers:`), used when a line has no `direction`. */
  registers?: Record<string, string> | undefined;
  /** Silence durations between segments. Omit for zero inserted silence (legacy byte concatenation). */
  pauses?: PauseConfig | undefined;
  /** How to handle Markdown `*emphasis*`: "strip" (default) or "upper" (for v4 emphasis). */
  emphasis?: "strip" | "upper" | undefined;
  /** Strip surrounding quotation marks on dialogue lines before TTS. Defaults to false. */
  stripDialogueQuotes?: boolean | undefined;
  /** Optional per-segment audio cache so re-rendering after small edits skips unchanged lines. */
  cache?: SegmentCache | undefined;
  /** Optional progress callback invoked after each spoken segment. */
  onProgress?: ((event: { index: number; total: number; speaker: string; cacheHit: boolean }) => void) | undefined;
}

export interface RenderLineInput {
  text: string;
  /** Voice/model to speak it in. Defaults to the adapter's narrator voice. */
  voiceRef?: string | VoiceSpec | undefined;
  /** Optional delivery note rendered as a bracket tag on Eleven v4/v3. */
  direction?: string | undefined;
  /** Optional IPA pronunciation map. */
  pronunciations?: Record<string, string> | undefined;
}

export interface PlannedSegment {
  index: number;
  speaker: string;
  paragraph?: number | undefined;
  spoken: boolean;
  voiceId?: string | undefined;
  modelId?: string | undefined;
  stability?: number | undefined;
  similarityBoost?: number | undefined;
  rawText: string;
  preparedText: string;
  characterCount: number;
  pauseAfterMs: number;
  cacheKey?: string | undefined;
}

export interface RenderPlan {
  segments: PlannedSegment[];
  spokenCount: number;
  totalCharacters: number;
  bySpeaker: Record<string, { segments: number; characters: number; voiceId?: string | undefined; modelId?: string | undefined }>;
}

export interface SegmentTiming {
  index: number;
  speaker: string;
  paragraph?: number | undefined;
  spoken: boolean;
  startMs: number;
  endMs: number;
  characterCount: number;
  cacheHit?: boolean | undefined;
}

/**
 * One spoken line, as audio bytes. Not stored by the renderer: the caller
 * uploads it where it belongs (a narrator question goes into the player's
 * space with its prompt).
 */
export interface RenderedLine {
  audio: Blob;
  durationSeconds?: number;
  durationMs?: number;
}

export interface RenderedAudio {
  /** Blob ref / URL to the finished chapter audio. */
  audioRef: string;
  durationSeconds?: number;
  /** Exact duration in milliseconds (from MP3 frame headers + silence frames). */
  durationMs?: number;
  /** Per-segment timing manifest for synchronized playback / visual novel talk frames. */
  timings?: SegmentTiming[];
  /** Stitched MP3 bytes, available for callers writing directly to local disk or custom storage. */
  bytes?: Uint8Array;
}

/**
 * Turns a chapter transcript into multi-voice audio using the cloned or designed voices.
 * First adapter is a TTS provider; long renders likely run as a background job.
 */
export interface AudioRenderer {
  /** Voices for characters whose players haven't given theirs. Without any, they're spoken in the narrator's. */
  readonly stockVoices?: readonly string[];
  render(input: RenderChapterInput): Promise<RenderedAudio>;
  /** Speak one line, e.g. a narrator question in session zero or a casting audition line. */
  renderLine(input: RenderLineInput): Promise<RenderedLine>;
  /** Optional dry-run planner: returns prepared segments and character counts with zero network calls. */
  plan?(input: RenderChapterInput): Promise<RenderPlan>;
}

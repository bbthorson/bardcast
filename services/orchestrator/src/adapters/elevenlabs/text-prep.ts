/**
 * Pure text-preparation and cache-key utilities for ElevenLabs TTS (v4 / v3 / v2).
 *
 * Keeps prose-exact scripts untouched on disk while preparing them for speech:
 * - strips surrounding dialogue quotation marks when requested
 * - handles Markdown `*emphasis*`
 * - substitutes IPA pronunciations (longest phrases first, word boundaries)
 * - formats `[bracket delivery tags]` for models that support them (`eleven_v4*`, `eleven_v3*`)
 */

export interface PrepareTextOptions {
  /** Strip a single pair of outer quotation marks (`"..."` or `“...”`). */
  stripDialogueQuotes?: boolean | undefined;
  /** How to handle Markdown `*emphasis*`: "strip" (default) or "upper". */
  emphasis?: "strip" | "upper" | undefined;
  /** Word/phrase -> IPA in slashes (e.g. `{ "Lavande": "/la.vɑ̃d/" }`). */
  pronunciations?: Record<string, string> | undefined;
  /** Delivery direction (e.g. "lowered voice" or "remembered; contemptuous, clipped"). */
  direction?: string | undefined;
  /** Target ElevenLabs model id; controls whether `[bracket tags]` are emitted. */
  modelId: string;
}

/** ElevenLabs v3 and v4 models interpret free-text `[bracket tags]` as delivery cues. */
export function supportsBracketTags(modelId: string): boolean {
  return /^eleven_v[34](?:$|_)/i.test(modelId);
}

/**
 * Strip a single pair of surrounding ASCII or curly double quotes from a dialogue span,
 * leaving inner quotes and apostrophes intact.
 */
export function stripOuterQuotes(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length >= 2) {
    if (trimmed.startsWith("\"") && trimmed.endsWith("\"")) {
      return trimmed.slice(1, -1).trim();
    }
    if (trimmed.startsWith("\u201c") && trimmed.endsWith("\u201d")) {
      return trimmed.slice(1, -1).trim();
    }
  }
  return trimmed;
}

/**
 * Handle Markdown `*italic*` emphasis spans.
 * - `"strip"` removes the asterisks cleanly.
 * - `"upper"` uppercases the emphasized text (Eleven v4 uses caps for vocal stress).
 */
export function applyEmphasis(text: string, mode: "strip" | "upper" = "strip"): string {
  return text.replace(/\*([^*\n]+)\*/g, (_m, inner: string) =>
    mode === "upper" ? inner.toUpperCase() : inner,
  );
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Substitute pronunciation overrides (e.g. IPA in slashes) on word boundaries.
 * Longer phrases are applied first so multi-word entries ("coq au vin") win over
 * single-word substrings.
 */
export function applyPronunciations(text: string, pronunciations?: Record<string, string>): string {
  if (!pronunciations) return text;
  const entries = Object.entries(pronunciations)
    .filter(([k, v]) => k.trim().length > 0 && v.trim().length > 0)
    .sort((a, b) => b[0].length - a[0].length);
  if (entries.length === 0) return text;

  let out = text;
  for (const [term, ipa] of entries) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(term.trim())}(?![\\p{L}\\p{N}])`, "giu");
    out = out.replace(re, ipa.trim());
  }
  return out;
}

/**
 * Format a direction string into an Eleven v4/v3 bracket tag.
 * Strips any accidental square brackets inside the note and normalizes whitespace.
 */
export function formatBracketTag(direction: string): string | null {
  const cleaned = direction
    .replace(/[[\]]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > 0 ? `[${cleaned}]` : null;
}

/** Prepare one script segment's raw text for ElevenLabs synthesis. */
export function prepareSegmentText(rawText: string, options: PrepareTextOptions): string {
  let text = options.stripDialogueQuotes ? stripOuterQuotes(rawText) : rawText.trim();
  if (!text) return "";

  text = applyEmphasis(text, options.emphasis ?? "strip");
  text = applyPronunciations(text, options.pronunciations);

  if (options.direction && supportsBracketTags(options.modelId)) {
    const tag = formatBracketTag(options.direction);
    if (tag) {
      text = `${tag} ${text}`;
    }
  }

  return text;
}

export interface CacheKeyInput {
  voiceId: string;
  modelId: string;
  stability: number;
  similarityBoost: number;
  outputFormat: string;
  preparedText: string;
}

/**
 * Compute a deterministic SHA-256 hex cache key for a single TTS request using
 * Web Crypto (works identically in Cloudflare Workers and Node 22+).
 */
export async function segmentCacheKey(input: CacheKeyInput): Promise<string> {
  const payload = JSON.stringify([
    input.voiceId,
    input.modelId,
    input.stability,
    input.similarityBoost,
    input.outputFormat,
    input.preparedText,
  ]);
  const data = new TextEncoder().encode(payload);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

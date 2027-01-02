/**
 * Audio capture and upload bounds shared between the clients and the
 * orchestrator. Antiphony caps recorded audio posts at 90 seconds; capping
 * both the recorder and the upload size keeps clients within Antiphony's limit
 * and bounds memory/upstream cost on the orchestrator.
 */

/** Antiphony's maximum recording duration (90 seconds). */
export const MAX_AUDIO_DURATION_MS = 90_000;

/** Maximum accepted audio upload payload (5 MiB — generous headroom for 90s compressed audio). */
export const MAX_AUDIO_UPLOAD_BYTES = 5 * 1024 * 1024;

/**
 * Check whether an uploaded audio MIME type is acceptable. Empty strings are
 * allowed (browsers/tests sometimes omit `Blob.type` and the gateway defaults
 * to `audio/webm`); otherwise it must be `audio/*` or `video/webm` (which
 * Chromium's MediaRecorder can emit for audio-only WebM containers).
 */
export function isAllowedAudioMimeType(mimeType: string): boolean {
  const base = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!base) return true;
  return base.startsWith("audio/") || base === "video/webm";
}

/** A line for the fire an invite opens on: long enough to be somebody, short enough that three are heard. */
export const MAX_LINE_DURATION_MS = 10_000;
/** Generous for ten seconds however a phone records it, and far less than a whole answer. */
export const MAX_LINE_UPLOAD_BYTES = 1.5 * 1024 * 1024;

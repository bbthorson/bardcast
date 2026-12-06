/**
 * Pure-JS MPEG-1/2 Layer III (MP3) frame helpers — zero external binaries (no ffmpeg),
 * so the same stitching and timing code runs identically in Cloudflare Workers and Node.
 *
 * Uses MPEG-1 Layer III 44.1 kHz 128 kbps frames (matching ElevenLabs `mp3_44100_128`):
 * each frame is 1152 samples (~26.1224 ms) and 417 bytes (padding=0).
 */

const MPEG1_L3_BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0] as const;
const MPEG2_L3_BITRATES = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0] as const;

const SAMPLE_RATES: Record<number, readonly [number, number, number, number]> = {
  3: [44100, 48000, 32000, 0], // MPEG-1
  2: [22050, 24000, 16000, 0], // MPEG-2
  0: [11025, 12000, 8000, 0], // MPEG-2.5
};

/**
 * A single valid silent MPEG-1 Layer III frame at 44100 Hz, 128 kbps, mono (channel mode 3).
 * Header bytes:
 *   0xFF 0xFB -> sync (11 bits) + MPEG-1 (11) + Layer III (01) + no CRC (1)
 *   0x90      -> bitrate index 9 (128 kbps) + sample rate index 0 (44100 Hz) + padding 0 + private 0
 *   0xC4      -> mono (11) + mode ext 00 + copyright 0 + original 1 + emphasis 00
 * Frame size = floor(144 * 128000 / 44100) + 0 = 417 bytes; duration = 1152 / 44100 s ≈ 26.1224 ms.
 */
const SILENT_FRAME_44100_128 = (() => {
  const frame = new Uint8Array(417);
  frame[0] = 0xff;
  frame[1] = 0xfb;
  frame[2] = 0x90;
  frame[3] = 0xc4;
  return frame;
})();

const SILENT_FRAME_DURATION_MS = (1152 / 44100) * 1000;

/** Generate an MP3 buffer of pure silence of at least `durationMs` (rounded to nearest 26.12ms frame). */
export function generateSilenceMp3(durationMs: number): { bytes: Uint8Array; actualMs: number } {
  if (durationMs <= 0) {
    return { bytes: new Uint8Array(0), actualMs: 0 };
  }
  const frameCount = Math.max(1, Math.round(durationMs / SILENT_FRAME_DURATION_MS));
  const bytes = new Uint8Array(frameCount * SILENT_FRAME_44100_128.length);
  for (let i = 0; i < frameCount; i++) {
    bytes.set(SILENT_FRAME_44100_128, i * SILENT_FRAME_44100_128.length);
  }
  return { bytes, actualMs: Math.round(frameCount * SILENT_FRAME_DURATION_MS) };
}

/**
 * Strip leading ID3v2 and trailing ID3v1 tags from an MP3 chunk so stitched frames
 * form a clean, continuous MPEG bitstream without mid-file metadata headers.
 */
export function stripId3Tags(bytes: Uint8Array): Uint8Array {
  let start = 0;
  let end = bytes.length;

  // ID3v2 header at start: "ID3" + 2 version bytes + 1 flags byte + 4 synchsafe size bytes
  if (end - start >= 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    const tagSize =
      ((bytes[6]! & 0x7f) << 21) |
      ((bytes[7]! & 0x7f) << 14) |
      ((bytes[8]! & 0x7f) << 7) |
      (bytes[9]! & 0x7f);
    const hasFooter = (bytes[5]! & 0x10) !== 0;
    const totalTag = 10 + tagSize + (hasFooter ? 10 : 0);
    if (totalTag <= end) {
      start = totalTag;
    }
  }

  // ID3v1 tag at end: last 128 bytes starting with "TAG"
  if (end - start >= 128 && bytes[end - 128] === 0x54 && bytes[end - 127] === 0x41 && bytes[end - 126] === 0x47) {
    end -= 128;
  }

  return start === 0 && end === bytes.length ? bytes : bytes.subarray(start, end);
}

/**
 * Measure the exact duration of an MP3 buffer in milliseconds by walking MPEG Layer III
 * frame headers. Returns `null` if no valid MPEG frames are found (e.g. synthetic test bytes).
 */
export function measureMp3DurationMs(bytes: Uint8Array): number | null {
  const clean = stripId3Tags(bytes);
  let offset = 0;
  let totalMs = 0;
  let frames = 0;

  while (offset + 4 <= clean.length) {
    const b0 = clean[offset]!;
    const b1 = clean[offset + 1]!;
    const b2 = clean[offset + 2]!;

    // Frame sync: 11 set bits (0xFF, top 3 bits of b1)
    if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) {
      offset++;
      continue;
    }

    const versionId = (b1 >> 3) & 0x03; // 3=MPEG1, 2=MPEG2, 0=MPEG2.5, 1=reserved
    const layer = (b1 >> 1) & 0x03; // 1=Layer III
    const bitrateIdx = (b2 >> 4) & 0x0f;
    const sampleRateIdx = (b2 >> 2) & 0x03;
    const padding = (b2 >> 1) & 0x01;

    if (versionId === 1 || layer !== 1 || bitrateIdx === 0 || bitrateIdx === 15 || sampleRateIdx === 3) {
      offset++;
      continue;
    }

    const sampleRates = SAMPLE_RATES[versionId];
    if (!sampleRates) {
      offset++;
      continue;
    }
    const sampleRate = sampleRates[sampleRateIdx]!;
    const bitrateKbps = versionId === 3 ? MPEG1_L3_BITRATES[bitrateIdx]! : MPEG2_L3_BITRATES[bitrateIdx]!;
    if (!sampleRate || !bitrateKbps) {
      offset++;
      continue;
    }

    const samplesPerFrame = versionId === 3 ? 1152 : 576;
    const frameLength = Math.floor(((samplesPerFrame / 8) * bitrateKbps * 1000) / sampleRate) + padding;
    if (frameLength < 4 || offset + frameLength > clean.length) {
      break;
    }

    totalMs += (samplesPerFrame / sampleRate) * 1000;
    frames++;
    offset += frameLength;
  }

  return frames > 0 ? Math.round(totalMs) : null;
}

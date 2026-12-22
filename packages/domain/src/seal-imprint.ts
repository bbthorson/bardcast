import { z } from "zod";

/** Spokes in a full-size seal. */
export const IMPRINT_SPOKES = 72;

/**
 * What a player's voice pressed into their seal: how loud each slice of a short
 * recording was, 0 to 1. The whole party sees it, so it's deliberately only
 * that. It holds no words, and (unlike a voiceprint) can't pick a speaker out.
 */
export const SealImprint = z.array(z.number().min(0).max(1)).length(IMPRINT_SPOKES);
export type SealImprint = z.infer<typeof SealImprint>;

/** Below this (of full scale) a recording is a quiet room, not a voice. */
const SILENCE = 0.01;
const WINDOWS = 400;

const loudness = (samples: Float32Array, from: number, to: number) => {
  let sum = 0;
  for (let i = from; i < to; i++) sum += samples[i]! ** 2;
  return Math.sqrt(sum / Math.max(1, to - from));
};

/** Press mono audio into an imprint. Null when there's no voice in it to press. */
export function imprintOf(samples: Float32Array): SealImprint | null {
  // Leave out the pause before someone speaks and the reach for the stop button.
  const size = Math.max(1, Math.floor(samples.length / WINDOWS));
  const windows = Array.from({ length: Math.floor(samples.length / size) }, (_, i) => loudness(samples, i * size, (i + 1) * size));
  const loudest = Math.max(0, ...windows);
  if (loudest < SILENCE) return null;
  const speaking = windows.flatMap((v, i) => (v > loudest * 0.08 ? [i] : []));
  const start = speaking[0]! * size;
  const end = (speaking.at(-1)! + 1) * size;
  if (end - start < IMPRINT_SPOKES) return null;

  const at = (i: number) => start + Math.floor((i / IMPRINT_SPOKES) * (end - start));
  const slices = Array.from({ length: IMPRINT_SPOKES }, (_, i) => loudness(samples, at(i), at(i + 1)));
  // Scaled to the speaker, so a quiet microphone presses as deep as a loud one; one bump can't flatten the rest.
  const full = [...slices].sort((a, b) => a - b)[Math.floor(IMPRINT_SPOKES * 0.95)]! || loudest;
  return slices.map((v) => Math.round(Math.min(1, (v / full) ** 0.7) * 100) / 100);
}

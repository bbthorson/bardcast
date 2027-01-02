import { z } from "zod";
import type { BehaviorModel } from "./character.js";
import type { CampaignSeat } from "./seat.js";
import type { VoiceProfile } from "./voice.js";

/**
 * The readiness gate.
 *
 * The DM is told "the audio is processing" only once the party has enough
 * signal to generate a believable chapter. "Enough" spans three axes that the
 * prompt replies feed: a character SHEET, a BEHAVIOR model, and a VOICE clone.
 *
 * This is a PURE function over the current state — no I/O — so it can run in the
 * orchestrator, in either client for live progress UI, and in tests. Thresholds
 * live in one place (`DEFAULT_THRESHOLDS`) and a campaign picks a named preset.
 */

export const ReadinessThresholds = z.object({
  /** Min number of traits with confidence ≥ minTraitConfidence. */
  minConfidentTraits: z.number().int().min(0).default(5),
  minTraitConfidence: z.number().int().min(0).max(100).default(60),
  /** Min exemplars (or a trained modelRef) before behavior counts as ready. */
  minBehaviorExemplars: z.number().int().min(0).default(8),
  /** Everyone has said whether their character speaks in their own voice, and a yes has become one. */
  requireVoice: z.boolean().default(true),
});
export type ReadinessThresholds = z.infer<typeof ReadinessThresholds>;

export const DEFAULT_THRESHOLDS: ReadinessThresholds = ReadinessThresholds.parse({});

/** Named levels a DM picks between. The campaign keeps the name; what it means lives only here. */
export const READINESS_PRESETS = {
  playtest: {
    label: "Quick start",
    about: "One answer each is enough.",
    thresholds: ReadinessThresholds.parse({ minConfidentTraits: 0, minBehaviorExemplars: 1 }),
  },
  standard: {
    label: "Full",
    about: `${DEFAULT_THRESHOLDS.minConfidentTraits} traits, ${DEFAULT_THRESHOLDS.minBehaviorExemplars} answers each, so characters sound more like themselves.`,
    thresholds: DEFAULT_THRESHOLDS,
  },
} as const satisfies Record<string, { label: string; about: string; thresholds: ReadinessThresholds }>;

export type ReadinessPreset = keyof typeof READINESS_PRESETS;
export const ReadinessPreset = z.enum(Object.keys(READINESS_PRESETS) as [ReadinessPreset, ...ReadinessPreset[]]);

/** What a campaign uses until its DM chooses: what the DM console always started with. */
export const DEFAULT_READINESS: ReadinessPreset = "playtest";

export const thresholdsOf = (campaign: { readiness?: ReadinessPreset | undefined } | null): ReadinessThresholds =>
  READINESS_PRESETS[campaign?.readiness ?? DEFAULT_READINESS].thresholds;

/** What Bardcast learns about a character. Also what a prompt can be meant to draw out. */
export const ReadinessAxis = z.enum(["sheet", "behavior", "voice"]);
export type ReadinessAxis = z.infer<typeof ReadinessAxis>;

/** Per-axis result, so a UI can show exactly what's still missing. */
const AxisStatus = z.object({
  ready: z.boolean(),
  /** 0..1 progress toward this axis being ready. */
  progress: z.number(),
  detail: z.string(),
});
type AxisStatus = z.infer<typeof AxisStatus>;

const CharacterReadiness = z.object({
  ready: z.boolean(),
  sheet: AxisStatus,
  behavior: AxisStatus,
  voice: AxisStatus,
  /** What to prompt for next to close the biggest gap. */
  nextFocus: ReadinessAxis.nullable(),
});
export type CharacterReadiness = z.infer<typeof CharacterReadiness>;

export interface CharacterSignal {
  /** This campaign's seat: its reply-inferred traits are the sheet axis. */
  seat?: CampaignSeat | undefined;
  behavior?: BehaviorModel | undefined;
  voice?: VoiceProfile | undefined;
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

export function evaluateCharacter(
  signal: CharacterSignal,
  thresholds: ReadinessThresholds = DEFAULT_THRESHOLDS,
): CharacterReadiness {
  const confidentTraits = (signal.seat?.traits ?? []).filter(
    (t) => (t.confidence ?? 0) >= thresholds.minTraitConfidence,
  ).length;
  const sheet: AxisStatus = {
    ready: confidentTraits >= thresholds.minConfidentTraits,
    progress:
      thresholds.minConfidentTraits === 0
        ? 1
        : clamp01(confidentTraits / thresholds.minConfidentTraits),
    detail: `${confidentTraits}/${thresholds.minConfidentTraits} confident traits`,
  };

  const exemplars = signal.behavior?.exemplars.length ?? 0;
  const hasTrainedModel = Boolean(signal.behavior?.modelRef);
  const behavior: AxisStatus = {
    ready: hasTrainedModel || exemplars >= thresholds.minBehaviorExemplars,
    progress: hasTrainedModel
      ? 1
      : thresholds.minBehaviorExemplars === 0
        ? 1
        : clamp01(exemplars / thresholds.minBehaviorExemplars),
    detail: hasTrainedModel
      ? "behavior model trained"
      : `${exemplars}/${thresholds.minBehaviorExemplars} behavior exemplars`,
  };

  // A no is an answer: they speak in a stock voice, and the episode goes on.
  const saidNo = signal.voice?.consent === false;
  const voiceReady = (signal.voice?.status === "ivc" || signal.voice?.status === "pvc") && signal.voice?.consent === true;
  const voice: AxisStatus = {
    ready: !thresholds.requireVoice || voiceReady || saidNo,
    progress: voiceReady || saidNo ? 1 : 0,
    detail: thresholds.requireVoice
      ? voiceReady
        ? "voice ready"
        : !signal.voice
          ? "hasn't said yet"
          : saidNo
            ? "a stock voice: they said no to a clone"
            : "needs one more recorded answer"
      : "voice not required",
  };

  const axes = [
    ["sheet", sheet],
    ["behavior", behavior],
    ["voice", voice],
  ] as const;
  const weakest = axes
    .filter(([, a]) => !a.ready)
    .sort(([, a], [, b]) => a.progress - b.progress)[0];

  return {
    ready: sheet.ready && behavior.ready && voice.ready,
    sheet,
    behavior,
    voice,
    nextFocus: weakest ? weakest[0] : null,
  };
}

export const PartyReadiness = z.object({
  /** True when the campaign can generate its next chapter. */
  ready: z.boolean(),
  perCharacter: z.record(z.string(), CharacterReadiness),
  /** Characters not yet ready, with the axis to push on next. */
  blocking: z.array(z.object({ characterId: z.string(), nextFocus: ReadinessAxis.nullable() })),
});
export type PartyReadiness = z.infer<typeof PartyReadiness>;

/**
 * Whole-party gate. The default policy: every character in the party must be
 * ready. (A future policy could allow generating with a subset; kept simple
 * here so the seam is obvious.)
 */
export function evaluateParty(
  party: Record<string, CharacterSignal>,
  thresholds: ReadinessThresholds = DEFAULT_THRESHOLDS,
): PartyReadiness {
  const perCharacter: Record<string, CharacterReadiness> = {};
  const blocking: PartyReadiness["blocking"] = [];

  for (const [characterId, signal] of Object.entries(party)) {
    const r = evaluateCharacter(signal, thresholds);
    perCharacter[characterId] = r;
    if (!r.ready) blocking.push({ characterId, nextFocus: r.nextFocus });
  }

  return {
    ready: blocking.length === 0 && Object.keys(party).length > 0,
    perCharacter,
    blocking,
  };
}

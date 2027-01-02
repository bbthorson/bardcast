import type { ScriptLine } from "@bardcast/domain";
import type {
  AudioRenderer,
  PauseConfig,
  PlannedSegment,
  RenderChapterInput,
  RenderedAudio,
  RenderedLine,
  RenderLineInput,
  RenderPlan,
  SegmentTiming,
  VoiceSpec,
} from "../../ports/audio-renderer.js";

import { aiGatewayBaseUrl, aiGatewayHeaders, type AiGatewayConfig } from "../ai-gateway.js";
import { generateSilenceMp3, measureMp3DurationMs, stripId3Tags } from "./mp3.js";
import { prepareSegmentText, segmentCacheKey } from "./text-prep.js";

export interface AudioStorageAdapter {
  storeAudio(key: string, buffer: Uint8Array, contentType: string): Promise<string>;
}

export interface ElevenLabsAudioRendererConfig {
  apiKey: string;
  baseUrl?: string;
  /**
   * Send text-to-speech through a Cloudflare AI Gateway instead of straight to
   * ElevenLabs. Same key, same voices (cloned or designed): the gateway only
   * passes the call through. Takes precedence over `baseUrl`.
   */
  gateway?: AiGatewayConfig;
  defaultNarratorVoiceId?: string;
  /** Voices for characters whose players haven't given theirs. Defaults to `STOCK_VOICES`. */
  stockVoiceIds?: readonly string[];
  /** Default ElevenLabs model id. Defaults to `"eleven_v4"`. */
  modelId?: string;
  /** Optional explicit ElevenLabs `output_format` query parameter (e.g. `"mp3_44100_128"`). */
  outputFormat?: string;
  /** Default voice stability (0..1). Defaults to `0.5`. */
  defaultStability?: number;
  /** Default voice similarity boost (0..1). Defaults to `0.75`. */
  defaultSimilarityBoost?: number;
  storage?: AudioStorageAdapter;
  fetchImpl?: typeof fetch;
}

/**
 * Talia, Darian and Warren: three ElevenLabs suggested when its default voices
 * ended on 2026-12-31. They're in its Voice Library, which needs a paid plan.
 */
export const STOCK_VOICES = ["OZ0L6eISlOejga3XjDFt", "gOupLcAkjEnguROwi4oS", "7QN34D2r3hCNwbOYIeK0"] as const;

const SCENE_BREAK_RE = /^\s*(?:-{3,}|\*{3,}|(?:\*\s+){2,}\*)\s*$/;

function isSceneBreak(text: string): boolean {
  return SCENE_BREAK_RE.test(text);
}

interface ResolvedVoice {
  voiceId: string;
  modelId: string;
  stability: number;
  similarityBoost: number;
}

function resolveVoice(
  raw: string | VoiceSpec | undefined,
  defaults: ResolvedVoice,
): ResolvedVoice {
  if (!raw) {
    return { ...defaults };
  }
  if (typeof raw === "string") {
    return { ...defaults, voiceId: raw };
  }
  return {
    voiceId: raw.voiceId,
    modelId: raw.modelId ?? defaults.modelId,
    stability: raw.stability ?? defaults.stability,
    similarityBoost: raw.similarityBoost ?? defaults.similarityBoost,
  };
}

function computePauseMs(
  lines: ScriptLine[],
  index: number,
  pauses: PauseConfig | undefined,
): number {
  const line = lines[index]!;
  if (line.pauseAfterMs !== undefined) {
    return line.pauseAfterMs;
  }
  if (!pauses) {
    return 0;
  }

  if (line.spoken === false) {
    return isSceneBreak(line.text) ? (pauses.sceneBreakMs ?? 0) : 0;
  }

  // Look ahead for the next spoken line; if an unspoken scene break sits in between,
  // let the scene break carry the pause instead of doubling up.
  const next = lines[index + 1];
  if (!next) {
    return 0;
  }
  if (next.spoken === false) {
    return isSceneBreak(next.text) ? 0 : (pauses.paragraphMs ?? 0);
  }
  if (line.paragraph !== undefined && next.paragraph !== undefined && line.paragraph !== next.paragraph) {
    return pauses.paragraphMs ?? 0;
  }
  return pauses.turnMs ?? 0;
}

/**
 * Production AudioRenderer adapter for ElevenLabs (defaulting to `eleven_v4`).
 *
 * Implements:
 * 1. Multi-voice dialogue synthesis across cloned or designed voices + narrator.
 * 2. Pure text preparation (quote stripping, IPA pronunciations, emphasis, v4/v3 bracket delivery tags).
 * 3. Dry-run planning (`plan()`) and content-hashed per-segment caching (`SegmentCache`).
 * 4. Pure-JS MP3 stitching with silence pauses and millisecond-accurate segment timings.
 * 5. Cloudflare AI Gateway pass-through and R2/S3 persistence (or base64 data URI fallback).
 */
export class ElevenLabsAudioRenderer implements AudioRenderer {
  readonly stockVoices: readonly string[];
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly defaultNarratorVoiceId: string;
  private readonly modelId: string;
  private readonly outputFormat: string | undefined;
  private readonly defaultStability: number;
  private readonly defaultSimilarityBoost: number;

  constructor(private readonly config: ElevenLabsAudioRendererConfig) {
    this.baseUrl = (
      config.gateway ? aiGatewayBaseUrl(config.gateway, "elevenlabs") : (config.baseUrl ?? "https://api.elevenlabs.io")
    ).replace(/\/+$/, "");
    this.fetchImpl = config.fetchImpl ?? ((...args) => globalThis.fetch(...args));
    // Default narrator voice: Rachel (calm, clear storytelling)
    this.defaultNarratorVoiceId = config.defaultNarratorVoiceId ?? "21m00Tcm4TlvDq8ikWAM";
    this.stockVoices = config.stockVoiceIds?.length ? config.stockVoiceIds : STOCK_VOICES;
    this.modelId = config.modelId ?? "eleven_v4";
    this.outputFormat = config.outputFormat;
    this.defaultStability = config.defaultStability ?? 0.5;
    this.defaultSimilarityBoost = config.defaultSimilarityBoost ?? 0.75;
  }

  /**
   * Build a deterministic dry-run plan for a chapter script without calling ElevenLabs.
   * Returns exact prepared text, voice/model selection, character counts, and cache keys.
   */
  async plan(input: RenderChapterInput): Promise<RenderPlan> {
    const lines: ScriptLine[] =
      input.script && input.script.length > 0
        ? input.script
        : [{ speaker: "narrator", text: input.transcript }];

    const segments: PlannedSegment[] = [];
    const bySpeaker: RenderPlan["bySpeaker"] = {};
    let spokenCount = 0;
    let totalCharacters = 0;

    const defaults = {
      voiceId: this.defaultNarratorVoiceId,
      modelId: this.modelId,
      stability: this.defaultStability,
      similarityBoost: this.defaultSimilarityBoost,
    };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      const pauseAfterMs = computePauseMs(lines, i, input.pauses);

      if (line.spoken === false) {
        segments.push({
          index: i,
          speaker: line.speaker,
          paragraph: line.paragraph,
          spoken: false,
          rawText: line.text,
          preparedText: "",
          characterCount: 0,
          pauseAfterMs,
        });
        continue;
      }

      const rawVoice =
        input.voices[line.speaker] ??
        (line.speaker === "narrator" ? input.narratorVoiceRef : undefined);
      const voice = resolveVoice(rawVoice, defaults);

      const direction = line.direction ?? input.registers?.[line.speaker];
      const preparedText = prepareSegmentText(line.text, {
        stripDialogueQuotes: input.stripDialogueQuotes && line.speaker !== "narrator",
        emphasis: input.emphasis,
        pronunciations: input.pronunciations,
        direction,
        modelId: voice.modelId,
      });

      if (!preparedText) {
        segments.push({
          index: i,
          speaker: line.speaker,
          paragraph: line.paragraph,
          spoken: false,
          rawText: line.text,
          preparedText: "",
          characterCount: 0,
          pauseAfterMs,
        });
        continue;
      }

      const cacheKey = await segmentCacheKey({
        voiceId: voice.voiceId,
        modelId: voice.modelId,
        stability: voice.stability,
        similarityBoost: voice.similarityBoost,
        outputFormat: this.outputFormat ?? "mp3_44100_128",
        preparedText,
      });

      spokenCount++;
      totalCharacters += preparedText.length;

      const bucket = bySpeaker[line.speaker] ?? {
        segments: 0,
        characters: 0,
        voiceId: voice.voiceId,
        modelId: voice.modelId,
      };
      bucket.segments++;
      bucket.characters += preparedText.length;
      bySpeaker[line.speaker] = bucket;

      segments.push({
        index: i,
        speaker: line.speaker,
        paragraph: line.paragraph,
        spoken: true,
        voiceId: voice.voiceId,
        modelId: voice.modelId,
        stability: voice.stability,
        similarityBoost: voice.similarityBoost,
        rawText: line.text,
        preparedText,
        characterCount: preparedText.length,
        pauseAfterMs,
        cacheKey,
      });
    }

    return { segments, spokenCount, totalCharacters, bySpeaker };
  }

  async render(input: RenderChapterInput): Promise<RenderedAudio> {
    if (!this.config.apiKey) {
      throw new Error("ELEVENLABS_API_KEY is not configured.");
    }

    const plan = await this.plan(input);
    const audioBuffers: Uint8Array[] = [];
    const timings: SegmentTiming[] = [];
    let cursorMs = 0;
    let spokenIndex = 0;

    for (const seg of plan.segments) {
      const startMs = cursorMs;

      if (seg.spoken && seg.voiceId && seg.modelId) {
        let bytes: Uint8Array | null = null;
        let cacheHit = false;

        if (input.cache && seg.cacheKey) {
          bytes = await input.cache.get(seg.cacheKey);
          cacheHit = bytes !== null;
        }

        if (!bytes) {
          bytes = await this.speak({
            text: seg.preparedText,
            voiceId: seg.voiceId,
            modelId: seg.modelId,
            stability: seg.stability ?? this.defaultStability,
            similarityBoost: seg.similarityBoost ?? this.defaultSimilarityBoost,
            speaker: seg.speaker,
          });
          if (input.cache && seg.cacheKey) {
            await input.cache.set(seg.cacheKey, bytes);
          }
        }

        const cleanBytes = input.pauses ? stripId3Tags(bytes) : bytes;
        audioBuffers.push(cleanBytes);

        const measuredMs = measureMp3DurationMs(cleanBytes);
        const segDurationMs = measuredMs ?? Math.max(1000, Math.round((seg.characterCount / 15) * 1000));
        cursorMs += segDurationMs;

        timings.push({
          index: seg.index,
          speaker: seg.speaker,
          paragraph: seg.paragraph,
          spoken: true,
          startMs,
          endMs: cursorMs,
          characterCount: seg.characterCount,
          cacheHit,
        });

        spokenIndex++;
        input.onProgress?.({
          index: spokenIndex,
          total: plan.spokenCount,
          speaker: seg.speaker,
          cacheHit,
        });
      }

      if (seg.pauseAfterMs > 0) {
        const silence = generateSilenceMp3(seg.pauseAfterMs);
        if (silence.bytes.length > 0) {
          audioBuffers.push(silence.bytes);
          cursorMs += silence.actualMs;
        }
        if (!seg.spoken) {
          timings.push({
            index: seg.index,
            speaker: seg.speaker,
            paragraph: seg.paragraph,
            spoken: false,
            startMs,
            endMs: cursorMs,
            characterCount: 0,
          });
        }
      }
    }

    // Concatenate audio buffers (valid for continuous MPEG Layer III streams)
    const totalLength = audioBuffers.reduce((acc, b) => acc + b.length, 0);
    const combined = new Uint8Array(totalLength);
    let offset = 0;
    for (const b of audioBuffers) {
      combined.set(b, offset);
      offset += b.length;
    }

    let audioRef: string;
    if (this.config.storage) {
      const key =
        input.campaignId && input.chapterId
          ? `chapters/${input.campaignId}/${input.chapterId}.mp3`
          : `chapters/chapter-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.mp3`;
      audioRef = await this.config.storage.storeAudio(key, combined, "audio/mpeg");
    } else {
      const base64 = Buffer.from(combined).toString("base64");
      audioRef = `data:audio/mpeg;base64,${base64}`;
    }

    return {
      audioRef,
      durationSeconds: Math.max(1, Math.round(cursorMs / 1000)),
      durationMs: cursorMs,
      timings,
      bytes: combined,
    };
  }

  async renderLine(input: RenderLineInput): Promise<RenderedLine> {
    if (!this.config.apiKey) {
      throw new Error("ELEVENLABS_API_KEY is not configured.");
    }
    const voice = resolveVoice(input.voiceRef, {
      voiceId: this.defaultNarratorVoiceId,
      modelId: this.modelId,
      stability: this.defaultStability,
      similarityBoost: this.defaultSimilarityBoost,
    });
    const preparedText = prepareSegmentText(input.text, {
      pronunciations: input.pronunciations,
      direction: input.direction,
      modelId: voice.modelId,
    });
    const bytes = await this.speak({
      text: preparedText,
      voiceId: voice.voiceId,
      modelId: voice.modelId,
      stability: voice.stability,
      similarityBoost: voice.similarityBoost,
      speaker: "narrator",
    });
    const measuredMs = measureMp3DurationMs(bytes);
    const durationMs = measuredMs ?? Math.max(1000, Math.round((preparedText.length / 15) * 1000));
    return {
      audio: new Blob([bytes], { type: "audio/mpeg" }),
      durationSeconds: Math.max(1, Math.round(durationMs / 1000)),
      durationMs,
    };
  }

  /** One text-to-speech call. */
  private async speak(params: {
    text: string;
    voiceId: string;
    modelId: string;
    stability: number;
    similarityBoost: number;
    speaker: string;
  }): Promise<Uint8Array<ArrayBuffer>> {
    const query = this.outputFormat ? `?output_format=${encodeURIComponent(this.outputFormat)}` : "";
    const res = await this.fetchImpl(`${this.baseUrl}/v1/text-to-speech/${params.voiceId}${query}`, {
      method: "POST",
      headers: {
        "xi-api-key": this.config.apiKey,
        "content-type": "application/json",
        accept: "audio/mpeg",
        ...aiGatewayHeaders(this.config.gateway),
      },
      body: JSON.stringify({
        text: params.text,
        model_id: params.modelId,
        voice_settings: {
          stability: params.stability,
          similarity_boost: params.similarityBoost,
        },
      }),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(`ElevenLabs TTS failed for speaker "${params.speaker}" (${res.status}): ${JSON.stringify(err)}`);
    }
    return new Uint8Array(await res.arrayBuffer());
  }
}

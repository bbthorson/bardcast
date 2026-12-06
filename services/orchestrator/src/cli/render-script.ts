#!/usr/bin/env tsx
/**
 * Reusable multi-voice script renderer CLI backed by Bardcast's ElevenLabsAudioRenderer.
 *
 * Usage:
 *   tsx src/cli/render-script.ts --input job.json [--execute] [--out out.mp3] [--timings out.timings.json] [--cache-dir .cache/audio]
 *
 * Dry-run by default: prints the prepared render plan, character counts, and cache status
 * without calling ElevenLabs. Pass `--execute` (with `ELEVENLABS_API_KEY` set) to synthesize
 * and stitch the MP3 + timings manifest. Routes through Cloudflare AI Gateway automatically
 * when `CLOUDFLARE_ACCOUNT_ID` and `AI_GATEWAY_ID` are set in the environment.
 */

import fs from "node:fs";
import path from "node:path";
import type { ScriptLine } from "@bardcast/domain";
import { ElevenLabsAudioRenderer } from "../adapters/elevenlabs/audio-renderer.js";
import type { PauseConfig, RenderChapterInput, SegmentCache, VoiceSpec } from "../ports/audio-renderer.js";

export interface RenderJobSpec {
  script: ScriptLine[];
  voices: Record<string, string | VoiceSpec>;
  narratorVoiceRef?: string | VoiceSpec;
  pronunciations?: Record<string, string>;
  registers?: Record<string, string>;
  pauses?: PauseConfig;
  emphasis?: "strip" | "upper";
  stripDialogueQuotes?: boolean;
  modelId?: string;
}

function createDiskCache(dir: string): SegmentCache {
  fs.mkdirSync(dir, { recursive: true });
  return {
    async get(key: string): Promise<Uint8Array | null> {
      const file = path.join(dir, `${key}.mp3`);
      if (!fs.existsSync(file)) return null;
      return new Uint8Array(fs.readFileSync(file));
    },
    async set(key: string, audio: Uint8Array): Promise<void> {
      const file = path.join(dir, `${key}.mp3`);
      fs.writeFileSync(file, audio);
    },
  };
}

function argValue(name: string): string | undefined {
  const idx = process.argv.indexOf(`--${name}`);
  return idx >= 0 ? process.argv[idx + 1] : undefined;
}

function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

async function main(): Promise<void> {
  const inputPath = argValue("input");
  const execute = hasFlag("execute");
  const outMp3 = argValue("out");
  const outTimings = argValue("timings");
  const cacheDir = argValue("cache-dir");
  const jsonOutput = hasFlag("json");

  if (!inputPath) {
    console.error("usage: render-script.ts --input <job.json> [--execute] [--out <file.mp3>] [--timings <file.json>] [--cache-dir <dir>] [--json]");
    process.exit(2);
  }

  const job = JSON.parse(fs.readFileSync(inputPath, "utf8")) as RenderJobSpec;
  const accountId = process.env["CLOUDFLARE_ACCOUNT_ID"];
  const gatewayId = process.env["AI_GATEWAY_ID"];
  const gatewayToken = process.env["AI_GATEWAY_TOKEN"];
  const gateway =
    accountId && gatewayId
      ? { accountId, gatewayId, ...(gatewayToken ? { token: gatewayToken } : {}) }
      : undefined;

  const renderer = new ElevenLabsAudioRenderer({
    apiKey: process.env["ELEVENLABS_API_KEY"] ?? "",
    ...(gateway ? { gateway } : {}),
    ...(job.modelId ? { modelId: job.modelId } : {}),
  });

  const cache = cacheDir ? createDiskCache(cacheDir) : undefined;
  const renderInput: RenderChapterInput = {
    transcript: "",
    script: job.script,
    voices: job.voices,
    narratorVoiceRef: job.narratorVoiceRef,
    pronunciations: job.pronunciations,
    registers: job.registers,
    pauses: job.pauses,
    emphasis: job.emphasis,
    stripDialogueQuotes: job.stripDialogueQuotes,
    cache,
  };

  const plan = await renderer.plan(renderInput);

  if (!execute) {
    let cachedCount = 0;
    if (cache) {
      for (const seg of plan.segments) {
        if (seg.spoken && seg.cacheKey && (await cache.get(seg.cacheKey))) {
          cachedCount++;
        }
      }
    }

    if (jsonOutput) {
      console.log(JSON.stringify({ mode: "dry-run", gateway: Boolean(gateway), cachedCount, plan }, null, 2));
      return;
    }

    console.log(`Dry run (pass --execute with ELEVENLABS_API_KEY to synthesize)`);
    console.log(`Gateway: ${gateway ? `Cloudflare AI Gateway (${gateway.gatewayId})` : "direct (api.elevenlabs.io)"}`);
    console.log(`Segments: ${plan.segments.length} total, ${plan.spokenCount} spoken (${cachedCount} cached)`);
    console.log(`Total characters: ${plan.totalCharacters.toLocaleString()}`);
    console.log("\nBy speaker:");
    for (const [speaker, stats] of Object.entries(plan.bySpeaker)) {
      console.log(
        `  - ${speaker}: ${stats.segments} seg(s), ${stats.characters.toLocaleString()} chars, voice=${stats.voiceId ?? "(unset)"}, model=${stats.modelId ?? "eleven_v4"}`,
      );
    }
    return;
  }

  if (!process.env["ELEVENLABS_API_KEY"]) {
    console.error("error: ELEVENLABS_API_KEY must be set when using --execute");
    process.exit(1);
  }

  const result = await renderer.render({
    ...renderInput,
    onProgress: ({ index, total, speaker, cacheHit }) => {
      if (!jsonOutput) {
        console.error(`[${index}/${total}] ${speaker}${cacheHit ? " (cache)" : ""}`);
      }
    },
  });

  if (outMp3 && result.bytes) {
    fs.mkdirSync(path.dirname(path.resolve(outMp3)), { recursive: true });
    fs.writeFileSync(outMp3, result.bytes);
  }
  if (outTimings && result.timings) {
    fs.mkdirSync(path.dirname(path.resolve(outTimings)), { recursive: true });
    fs.writeFileSync(
      outTimings,
      JSON.stringify(
        {
          durationMs: result.durationMs ?? 0,
          durationSeconds: result.durationSeconds ?? 0,
          segments: result.timings,
        },
        null,
        2,
      ) + "\n",
    );
  }

  if (jsonOutput) {
    console.log(
      JSON.stringify(
        {
          mode: "execute",
          outMp3: outMp3 ?? null,
          outTimings: outTimings ?? null,
          durationMs: result.durationMs,
          durationSeconds: result.durationSeconds,
          spokenCount: plan.spokenCount,
          totalCharacters: plan.totalCharacters,
        },
        null,
        2,
      ),
    );
  } else {
    console.log(
      `Rendered ${plan.spokenCount} spoken segments (${result.durationSeconds}s, ${result.durationMs}ms)` +
        (outMp3 ? ` -> ${outMp3}` : ""),
    );
  }
}

void main();

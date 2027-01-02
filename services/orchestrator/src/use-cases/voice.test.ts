import type { Creation } from "@bardcast/domain";
import { describe, expect, it } from "vitest";
import { InMemoryStore } from "../adapters/in-memory-store.js";
import type { CoreServices } from "../ports/index.js";
import { MAX_VOICE_SAMPLES, stockVoicesFor, trainVoiceIvc } from "./voice.js";

const ALICE = "did:plc:alice" as const;
const now = "2026-12-22T20:00:00.000Z";

const spoken = (n: number, words: number, unheard = false) => ({ reply: { uri: `at://r/${n}`, transcript: "word ".repeat(words), ...(unheard ? { unheard } : {}) } });
const typed = { reply: { transcript: "typed ".repeat(500) } };

async function setup(turns: unknown[], createIvc: (urls: string[]) => Promise<string>) {
  const store = new InMemoryStore();
  await store.putVoice(ALICE, { consent: true, status: "unlinked", createdAt: now });
  await store.putCreation("creation.1", { player: ALICE, status: "ready", turns, settled: {}, name: {}, createdAt: now, updatedAt: now } as unknown as Creation);
  const svc = {
    store,
    clock: () => new Date(now),
    antiphony: { playbackUrl: async (uri: string) => `https://signed/${uri}` },
    voice: { createIvc: ({ sampleAudioUrls }: { sampleAudioUrls: string[] }) => createIvc(sampleAudioUrls) },
  } as unknown as CoreServices;
  return { svc, store };
}

describe("building a voice from the walk", () => {
  it("uses the longest spoken answers, never typed or unheard ones", async () => {
    let used: string[] = [];
    const turns = [typed, spoken(99, 900, true), ...Array.from({ length: MAX_VOICE_SAMPLES + 3 }, (_, i) => spoken(i, i + 1))];
    const { svc, store } = await setup(turns, async (urls) => ((used = urls), "voice-1"));
    const result = await trainVoiceIvc(svc, { did: ALICE });
    expect(result).toMatchObject({ trained: true, sampleCount: MAX_VOICE_SAMPLES });
    expect(used[0]).toBe(`https://signed/at://r/${MAX_VOICE_SAMPLES + 2}`);
    expect(used).toHaveLength(MAX_VOICE_SAMPLES);
    expect(used.some((u) => u.endsWith("/99"))).toBe(false);
    expect(await store.getVoice(ALICE)).toMatchObject({ status: "ivc", modelRef: "voice-1" });
  });

  it("makes up what's missing from what they've said in campaigns, without what's been deleted", async () => {
    let used: string[] = [];
    const { svc, store } = await setup([typed, spoken(1, 5)], async (urls) => ((used = urls), "voice-1"));
    await store.putCreation("creation.2", { player: ALICE, status: "confirmed", character: "char.a", turns: [], settled: {}, name: {}, createdAt: now, updatedAt: now });
    await store.putBehavior("char.a", { modelRef: null, exemplars: [], sourceReplies: ["at://older", "at://gone", "at://newer"], updatedAt: now });
    const link = svc.antiphony.playbackUrl;
    svc.antiphony.playbackUrl = async (uri) => (uri === "at://gone" ? undefined : link(uri));
    await trainVoiceIvc(svc, { did: ALICE });
    expect(used).toEqual(["https://signed/at://r/1", "https://signed/at://newer", "https://signed/at://older"]);
  });

  it("tells whoever runs Bardcast when it fails, and can be tried again", async () => {
    const { svc, store } = await setup([spoken(1, 100)], async () => {
      throw new Error("ElevenLabs is down");
    });
    await expect(trainVoiceIvc(svc, { did: ALICE })).rejects.toThrow("down");
    expect((await store.listFailures()).map((f) => f.kind)).toEqual(["voice_clone"]);
    expect(await store.getVoice(ALICE)).toMatchObject({ status: "unlinked", consent: true });
  });
});

describe("stock voices", () => {
  const party = ["a", "b", "c", "d"];

  it("go to whoever hasn't got their own, all different while there are enough", () => {
    expect(stockVoicesFor(party, { b: "clone" }, ["x", "y", "z"])).toEqual({ a: "x", c: "z", d: "y" });
    expect(stockVoicesFor(["a", "b"], {}, ["x"])).toEqual({ a: "x", b: "x" });
    expect(stockVoicesFor(party, {}, [])).toEqual({});
  });

  it("stay the same when somebody else gives theirs", () => {
    expect(stockVoicesFor(party, {}, ["x", "y", "z", "w"])["c"]).toBe(stockVoicesFor(party, { a: "clone" }, ["x", "y", "z", "w"])["c"]);
  });
});

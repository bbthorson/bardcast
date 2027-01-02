import { expect, it } from "vitest";
import type { VoiceProfile } from "@bardcast/domain";
import { sqliteD1 } from "../adapters/d1/sqlite-d1.js";
import { TEST_USERS, testWorld } from "./index.js";
import { renderChapterAudio } from "../use-cases/index.js";
import { signInCookie } from "./stand-ins.js";

it("builds a voice, when they say yes, from what they've already said in a campaign", async () => {
  const { app, svc, inviteCode, campaignId } = await testWorld({ baseUrl: "http://test", appUrl: "http://app.test", db: sqliteD1() });
  const cookie = signInCookie(TEST_USERS.ilsa.did);
  const call = async <T>(method: string, path: string, body?: object | FormData): Promise<T> => {
    const json = body && !(body instanceof FormData);
    const res = await app.request(path, { method, headers: { cookie, ...(json ? { "content-type": "application/json" } : {}) }, ...(body ? { body: json ? JSON.stringify(body) : (body as FormData) } : {}) });
    expect([path, res.status < 300]).toEqual([path, true]);
    return (await res.json()) as T;
  };
  const { characters } = await call<{ characters: Array<{ id: string }> }>("GET", "/api/characters");
  const characterId = characters[0]!.id;
  await call("POST", "/api/campaigns/join", { code: inviteCode, characterId });
  const table = `/api/campaigns/${encodeURIComponent(campaignId)}`;
  const { prompts } = await call<{ prompts: Array<{ title: string; antiphonyPromptUri: string }> }>("GET", `${table}/prompts`);
  const form = new FormData();
  form.append("audio", new Blob([new Uint8Array(8)], { type: "audio/webm" }), "answer.webm");
  form.append("promptUri", prompts.find((p) => p.title === "Who takes the first watch?")!.antiphonyPromptUri);
  await call("POST", `${table}/characters/${encodeURIComponent(characterId)}/reply`, form);
  // Heard first, as it is by the time anyone's asked: what they say after a yes builds it by itself.
  await expect.poll(async () => (await svc.store.getBehavior(characterId))?.sourceReplies.length).toBe(1);

  await call("POST", "/api/voice/consent");
  const built = await call<{ profile: VoiceProfile; trained: boolean; sampleCount: number }>("POST", "/api/voice/ivc", {});
  expect(built).toMatchObject({ trained: true, sampleCount: 1, profile: { status: "ivc" } });

  // Changing her mind is a no: a stock voice, and nothing waits for her.
  await call("DELETE", "/api/voice");
  const readiness = await call<{ perCharacter: Record<string, { voice: { ready: boolean } }> }>("GET", `${table}/readiness?character=${encodeURIComponent(characterId)}`);
  expect(readiness.perCharacter[characterId]!.voice.ready).toBe(true);
  const voices: Array<Record<string, unknown>> = [];
  svc.audio = { ...svc.audio, stockVoices: ["stock-1", "stock-2", "stock-3"], renderLine: svc.audio.renderLine.bind(svc.audio), render: async (input) => (voices.push(input.voices), { audioRef: "x", durationSeconds: 1 }) };
  const [chapter] = await svc.store.listChapters(campaignId);
  await renderChapterAudio(svc, { campaignId, chapterId: `chapter.${campaignId}.${chapter!.index}` });
  expect(voices[0]![characterId]).toBe("stock-3");
});

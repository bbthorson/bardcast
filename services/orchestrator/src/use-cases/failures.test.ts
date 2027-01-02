import type { Chapter } from "@bardcast/domain";
import { PwaEngagementChannel } from "@bardcast/engagement";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryStore } from "../adapters/in-memory-store.js";
import { StubAudioRenderer } from "../adapters/stub-audio-renderer.js";
import { StubDecisionModel } from "../adapters/stub-decision-model.js";
import { StubIdentityProvider } from "../adapters/stub-identity-provider.js";
import { StubNarrativeWriter } from "../adapters/stub-narrative-writer.js";
import { StubVoiceCloner } from "../adapters/stub-voice-cloner.js";
import { createApp } from "../app.js";
import type { CoreServices } from "../ports/index.js";
import { freeStuckChapters, reportFailure } from "./failures.js";
import { renderChapterAudio } from "./generate-chapter.js";

const BOSS = "did:plc:boss";
const WREN = "did:plc:wren";
const TABLE = "campaign.greybridge";
const CH = `chapter.${TABLE}.1`;

let svc: CoreServices;
let pushes: Array<{ kind: string; to: string; body: string; url: string }>;
let now: number;
const later = (minutes: number) => (now += minutes * 60_000);

beforeEach(async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  pushes = [];
  now = Date.parse("2026-12-22T10:00:00.000Z");
  svc = {
    store: new InMemoryStore(),
    antiphony: {
      recording: async () => null,
      requestTranscript: async () => {},
      deleteReply: async () => {},
      listPrompts: async () => [],
      deletePrompt: async () => true,
      deleteSpace: async () => false,
      ensureSpace: async () => {},
      createPrompt: async () => Promise.reject(new Error("antiphony is down")),
      listReplies: async () => [],
      playbackUrl: async () => undefined,
      createReply: async () => "at://unused/1",
    },
    narrative: new StubNarrativeWriter(),
    voice: new StubVoiceCloner(),
    audio: new StubAudioRenderer(),
    identity: new StubIdentityProvider(),
    decisions: new StubDecisionModel(),
    engagement: new PwaEngagementChannel({ apiBaseUrl: "http://test", sendPush: async ({ kind, to, body, url }) => void pushes.push({ kind, to, body, url }) }),
    operators: [BOSS],
    clock: () => new Date(now),
  };
  await svc.store.putCampaign(TABLE, { title: "Greybridge", dm: "did:plc:dm", party: [`at://${WREN}`], createdAt: new Date(now).toISOString() });
});
afterEach(() => vi.restoreAllMocks());

const putChapter = (over: Partial<Chapter>) =>
  svc.store.putChapter(CH, {
    campaign: `at://${TABLE}`,
    index: 1,
    title: "The Iron Ring",
    status: "script_ready",
    script: [{ speaker: "narrator", text: "Snow falls." }],
    rollLog: [],
    beats: [],
    createdAt: new Date(now).toISOString(),
    ...over,
  });
const theChapter = async () => (await svc.store.listChapters(TABLE))[0]!;

describe("reportFailure", () => {
  it("tells whoever runs Bardcast once, however many things an outage hits", async () => {
    await reportFailure(svc, "transcript", "reply.1", new Error("down"));
    await reportFailure(svc, "transcript", "reply.2", new Error("still down"));
    expect(pushes).toEqual([{ kind: "failure", to: BOSS, body: "Getting the words of a recording", url: "/you" }]);
    expect(await svc.store.listFailures()).toMatchObject([{ kind: "transcript", count: 2, refs: ["reply.2", "reply.1"], detail: "still down" }]);

    later(61);
    await reportFailure(svc, "transcript", "reply.3", new Error("down again"));
    expect(pushes).toHaveLength(2);
  });

  it("doesn't count or alert again for the same thing, or for an error already reported", async () => {
    const err = new Error("down");
    await reportFailure(svc, "chapter", CH, err);
    await reportFailure(svc, "server", "POST /x", err);
    later(120);
    await reportFailure(svc, "chapter", CH, new Error("down"));
    expect(await svc.store.listFailures()).toMatchObject([{ kind: "chapter", count: 1, lastAt: "2026-12-22T12:00:00.000Z" }]);
    expect(pushes).toHaveLength(1);
  });

  it("never throws, even when it can't be saved", async () => {
    svc.store.putFailure = async () => Promise.reject(new Error("no database"));
    await expect(reportFailure(svc, "server", "GET /x", new Error("x"))).resolves.toBeUndefined();
  });
});

describe("a chapter that goes wrong", () => {
  it("can be voiced again, and is reported, when voicing fails", async () => {
    await putChapter({});
    svc.audio.render = async () => Promise.reject(new Error("no credits left"));
    await expect(renderChapterAudio(svc, { campaignId: TABLE, chapterId: CH })).rejects.toThrow("no credits left");
    expect((await theChapter()).status).toBe("script_ready");
    expect(await svc.store.listFailures()).toMatchObject([{ kind: "voicing", refs: [CH], detail: "no credits left" }]);
  });

  it("is freed when the server stopped halfway, but left alone while it may still be going", async () => {
    await putChapter({ status: "rendering", createdAt: "2026-12-01T00:00:00.000Z", workStartedAt: new Date(now).toISOString() });
    later(29);
    expect(await freeStuckChapters(svc)).toBe(0);
    later(2);
    expect(await freeStuckChapters(svc)).toBe(1);
    expect((await theChapter()).status).toBe("script_ready");
    expect(pushes).toHaveLength(1);

    await putChapter({ status: "writing", script: [], createdAt: "2026-12-01T00:00:00.000Z" });
    await freeStuckChapters(svc);
    expect((await theChapter()).status).toBe("failed");
  });
});

describe("over HTTP", () => {
  const call = (did: string | null, method: string, path: string, body?: unknown) =>
    createApp(svc).request(path, { method, headers: { ...(did ? { "x-acting-did": did } : {}), "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });

  it("takes reports from players, and shows them only to whoever runs Bardcast", async () => {
    const report = { kind: "microphone", detail: "NotReadableError: in use" };
    expect((await call(null, "POST", "/api/failures", report)).status).toBe(401);
    expect((await call(WREN, "POST", "/api/failures", { ...report, kind: "chapter" })).status).toBe(400);
    expect((await call(WREN, "POST", "/api/failures", report)).status).toBe(204);
    for (const did of [null, WREN]) expect((await call(did, "GET", "/api/failures")).status).toBe(404);
    expect((await call(WREN, "DELETE", "/api/failures/microphone")).status).toBe(404);

    expect(await (await call(BOSS, "GET", "/api/failures")).json()).toMatchObject({ failures: [{ kind: "microphone", detail: report.detail }] });
    expect(await (await call(BOSS, "GET", "/api/alerts")).json()).toEqual({ publicKey: null, operator: true });
    expect((await call(BOSS, "DELETE", "/api/failures/microphone")).status).toBe(204);
    expect(await svc.store.listFailures()).toEqual([]);
  });

  it("reports what no route caught", async () => {
    svc.store.listCampaigns = async () => Promise.reject(new Error("no database"));
    expect((await call(WREN, "GET", "/api/campaigns")).status).toBe(500);
    expect(await svc.store.listFailures()).toMatchObject([{ kind: "server", refs: ["GET /api/campaigns"] }]);
  });
});

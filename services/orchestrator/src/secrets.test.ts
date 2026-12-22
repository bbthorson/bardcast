import { campaignSpace, whisperSpace, type SpaceKey } from "@bardcast/domain";
import { PwaEngagementChannel } from "@bardcast/engagement";
import { beforeEach, describe, expect, it } from "vitest";
import { InMemoryStore } from "./adapters/in-memory-store.js";
import { StubAudioRenderer } from "./adapters/stub-audio-renderer.js";
import { StubDecisionModel } from "./adapters/stub-decision-model.js";
import { StubIdentityProvider } from "./adapters/stub-identity-provider.js";
import { StubNarrativeWriter } from "./adapters/stub-narrative-writer.js";
import { StubVoiceCloner } from "./adapters/stub-voice-cloner.js";
import { createApp } from "./app.js";
import type { AntiphonyReply } from "./ports/antiphony-gateway.js";
import type { CoreServices } from "./ports/index.js";
import { syncCampaignReplies } from "./use-cases/index.js";

const WREN = "did:plc:wren";
const BRAM = "did:plc:bram";
const DM = "did:plc:dm";
const CAMPAIGN = "campaign.vigil";

let store: InMemoryStore;
let svc: CoreServices;
let prompts: Array<{ uri: string; space: SpaceKey }>;
let replies: Array<AntiphonyReply & { space: SpaceKey }>;

const as = (did: string, path: string, init: RequestInit = {}) =>
  createApp(svc).request(`/api/campaigns/${CAMPAIGN}${path}`, { ...init, headers: { "X-Acting-Did": did, ...(init.headers as Record<string, string>) } });
const recording = (fields: Record<string, string> = {}) => {
  const body = new FormData();
  body.append("audio", new Blob(["sound"], { type: "audio/webm" }), "a.webm");
  for (const [k, v] of Object.entries(fields)) body.append(k, v);
  return { method: "POST", body };
};
const tell = (did: string) => as(did, "/secrets", recording());
const secrets = async (did: string) => ((await (await as(did, "/secrets")).json()) as { secrets: Array<{ characterId: string }> }).secrets.map((s) => s.characterId);
const ask = async (body: object) =>
  (await (await as(DM, "/prompts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "Q", ...body }) })).json()) as {
    antiphonyPromptUri: string;
  };

beforeEach(async () => {
  store = new InMemoryStore();
  prompts = [];
  replies = [];
  svc = {
    store,
    antiphony: {
      requestTranscript: async () => {},
      ensureSpace: async () => {},
      createPrompt: async ({ space }) => {
        const uri = `at://dev.antiphony.audio.post/p${prompts.length + 1}`;
        prompts.push({ uri, space });
        return { uri, cid: `cid-${uri}`, postId: uri.split("/").pop()!, createdAt: "" };
      },
      listReplies: async (promptUri) => replies.filter((r) => r.promptUri === promptUri),
      playbackUrl: async () => undefined,
      createReply: async ({ promptUri, actingDid, space }) => {
        const uri = `at://dev.antiphony.audio.post/r${replies.length + 1}`;
        replies.push({ uri, cid: "c", promptUri, author: actingDid, authorDid: actingDid, transcript: "I sold the map.", createdAt: `2026-01-0${replies.length + 1}T00:00:00Z`, space });
        return uri;
      },
    },
    narrative: new StubNarrativeWriter(),
    voice: new StubVoiceCloner(),
    audio: new StubAudioRenderer(),
    identity: new StubIdentityProvider(),
    decisions: new StubDecisionModel(),
    engagement: new PwaEngagementChannel({ apiBaseUrl: "http://test", sendPush: async () => {} }),
    clock: () => new Date("2026-01-05T00:00:00Z"),
  };
  await store.putCampaign(CAMPAIGN, { title: "Vigil", dm: DM, party: [`at://${WREN}`, `at://${BRAM}`], createdAt: "2026-01-01T00:00:00Z" });
});

describe("telling the DM a secret", () => {
  it("is heard by the DM and the player who told it, and nobody else", async () => {
    expect((await tell(WREN)).status).toBe(201);
    expect((await tell(BRAM)).status).toBe(201);
    expect(await secrets(DM)).toEqual([BRAM, WREN]);
    expect(await secrets(WREN)).toEqual([WREN]);
    expect(await secrets(BRAM)).toEqual([BRAM]);
    expect((await as("did:plc:stranger", "/secrets")).status).toBe(403);
    expect((await tell("did:plc:stranger")).status).toBe(403);
    expect((await tell(DM)).status).toBe(403);
  });

  it("is kept in a space only the two of them can read, on one line reused each time", async () => {
    await tell(WREN);
    await tell(WREN);
    expect(prompts.map((p) => p.space)).toEqual([whisperSpace(CAMPAIGN, WREN)]);
    expect(replies.map((r) => r.space)).toEqual([whisperSpace(CAMPAIGN, WREN), whisperSpace(CAMPAIGN, WREN)]);
  });

  it("keeps both when two are told at once", async () => {
    await Promise.all([tell(WREN), tell(WREN)]);
    expect(await secrets(DM)).toEqual([WREN, WREN]);
  });

  it("changes nothing on its own, and isn't listed as a question", async () => {
    await tell(WREN);
    await syncCampaignReplies(svc, { campaignId: CAMPAIGN });
    expect(await store.getBehavior(WREN)).toBeNull();
    expect(await store.getSeat(CAMPAIGN, WREN)).toBeNull();
    for (const did of [DM, WREN, BRAM]) expect(((await (await as(did, "/prompts")).json()) as { prompts: unknown[] }).prompts).toEqual([]);
  });

  it("needs a recording", async () => {
    expect((await as(WREN, "/secrets", { method: "POST", body: new FormData() })).status).toBe(400);
    expect((await as(WREN, "/secrets", { method: "POST" })).status).toBe(400);
    expect(prompts).toEqual([]);
  });
});

describe("a question put to one player alone", () => {
  it("lives in their whisper space with its answer; the rest stay in the campaign's", async () => {
    const alone = await ask({ audience: [WREN], heardBy: "dm" });
    await ask({ audience: [WREN], heardBy: "party" });
    await ask({ audience: [], heardBy: "dm" });
    expect(prompts.map((p) => p.space)).toEqual([whisperSpace(CAMPAIGN, WREN), campaignSpace(CAMPAIGN), campaignSpace(CAMPAIGN)]);

    const reply = (did: string) => as(did, `/characters/${did}/reply`, recording({ promptUri: alone.antiphonyPromptUri }));
    expect((await reply(BRAM)).status).toBe(404);
    expect((await reply(WREN)).status).toBe(201);
    expect(replies.map((r) => r.space)).toEqual([whisperSpace(CAMPAIGN, WREN)]);
  });
});

import { describe, expect, it } from "vitest";
import { AntiphonyError } from "./ports/antiphony-gateway.js";
import { MAX_AUDIO_UPLOAD_BYTES, spaceOfPost } from "@bardcast/domain";
import { createApp } from "./app.js";
import { InMemoryStore } from "./adapters/in-memory-store.js";
import { StubDecisionModel } from "./adapters/stub-decision-model.js";
import { StubIdentityProvider } from "./adapters/stub-identity-provider.js";
import { StubNarrativeWriter } from "./adapters/stub-narrative-writer.js";
import { StubVoiceCloner } from "./adapters/stub-voice-cloner.js";
import { StubAudioRenderer } from "./adapters/stub-audio-renderer.js";
import { PwaEngagementChannel } from "@bardcast/engagement";
import type { CoreServices } from "./ports/index.js";
import type { AntiphonyGateway } from "./ports/antiphony-gateway.js";
import { startMissingChats } from "./use-cases/chats.js";
import { takeSeat } from "./use-cases/seats.js";
import { writeSheetVersion } from "./use-cases/sheets.js";

type ReplyInput = Parameters<AntiphonyGateway["createReply"]>[0];

function fakeGateway(replies: ReplyInput[] = []): AntiphonyGateway {
  return {
    recording: async () => null,
    requestTranscript: async () => {},
    deleteReply: async () => {},
    listPrompts: async () => [],
    deletePrompt: async () => true,
    deleteSpace: async () => false,
    async ensureSpace() {},
    async createPrompt(input) {
      return {
        uri: "at:space/did:web:bardcast.app/app.bardcast.space.campaign/c/did:plc:dm/dev.antiphony.audio.post/p1",
        cid: "bafyp1",
        postId: "p1",
        title: input.title,
        createdAt: new Date().toISOString(),
      };
    },
    async listReplies() {
      return [];
    },
    async playbackUrl() {
      return undefined;
    },
    async createReply(input) {
      replies.push(input);
      return "at:space/did:web:bardcast.app/app.bardcast.space.campaign/c/did:plc:dm/dev.antiphony.audio.post/r1";
    },
  };
}

function mockServices(replies: ReplyInput[] = []): CoreServices {
  return {
    store: new InMemoryStore(),
    antiphony: fakeGateway(replies),
    narrative: new StubNarrativeWriter(),
    voice: new StubVoiceCloner(),
    audio: new StubAudioRenderer(),
    identity: new StubIdentityProvider(),
    decisions: new StubDecisionModel(),
    engagement: new PwaEngagementChannel({
      apiBaseUrl: "http://test",
      sendPush: async () => {},
    }),
    clock: () => new Date("2026-01-01T00:00:00Z"),
  };
}

describe("Orchestrator HTTP App", () => {
  it("responds to /healthz", async () => {
    const svc = mockServices();
    const app = createApp(svc);

    const res = await app.request("/healthz");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean };
    expect(body.ok).toBe(true);
  });

  it("handles the complete campaign lifecycle: create -> invite -> join", async () => {
    const svc = mockServices();
    const app = createApp(svc);

    // 1. Unauthenticated create fails
    const unauth = await app.request("/api/campaigns", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Quest for the Sunken Relic" }),
    });
    expect(unauth.status).toBe(401);

    // 2. DM creates campaign with authenticated DID
    const dmDid = "did:example:dm-sarah";
    const createRes = await app.request("/api/campaigns", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-Acting-Did": dmDid,
      },
      body: JSON.stringify({
        title: "Quest for the Sunken Relic",
        premise: "An underwater sunken city adventure.",
      }),
    });
    expect(createRes.status).toBe(201);
    const { id: campaignId, campaign } = (await createRes.json()) as {
      id: string;
      campaign: { dm: string; title: string };
    };
    expect(campaign.dm).toBe(dmDid);
    expect(campaign.title).toBe("Quest for the Sunken Relic");

    // 3. DM generates an invite code
    const inviteRes = await app.request(`/api/campaigns/${campaignId}/invites`, {
      method: "POST",
      headers: { "X-Acting-Did": dmDid },
    });
    expect(inviteRes.status).toBe(201);
    const { code } = (await inviteRes.json()) as { code: string };
    expect(code).toBeTruthy();

    // 4. Player joins using the invite code
    const playerDid = "did:example:player-bob";
    const joinRes = await app.request("/api/campaigns/join", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-Acting-Did": playerDid,
      },
      body: JSON.stringify({ code }),
    });
    expect(joinRes.status).toBe(200);
    const joined = (await joinRes.json()) as { campaign: { party: string[] } };
    expect(joined.campaign.party).toContain(`at://${playerDid}`);

    // 5. Player lists campaigns and finds it
    const listRes = await app.request("/api/campaigns", {
      headers: { "X-Acting-Did": playerDid },
    });
    expect(listRes.status).toBe(200);
    const list = (await listRes.json()) as { campaigns: Array<{ id: string }> };
    expect(list.campaigns.some((c) => c.id === campaignId)).toBe(true);

    // They're in its chat together, and nobody else can tell there is one.
    const chats = async (did?: string) => {
      const res = await app.request("/api/chats", did ? { headers: { "X-Acting-Did": did } } : {});
      return res.ok ? ((await res.json()) as { chats: unknown[] }).chats : res.status;
    };
    expect(await chats(playerDid)).toEqual([
      {
        id: campaignId.replace("campaign.", "chat."),
        name: "Quest for the Sunken Relic",
        members: [{ did: dmDid, admin: true }, { did: playerDid, admin: false }],
        campaigns: [{ id: campaignId, title: "Quest for the Sunken Relic", dm: dmDid, players: [playerDid], role: "member", mayJoin: false }],
        start: "yes",
        fire: { ask: false, there: [] },
      },
    ]);
    expect([await chats("did:example:stranger"), await chats()]).toEqual([[], 401]);

    // 6. Non-existent invite returns 404
    const badJoin = await app.request("/api/campaigns/join", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-Acting-Did": playerDid,
      },
      body: JSON.stringify({ code: "NONEXISTENT" }),
    });
    expect(badJoin.status).toBe(404);
  });

  it("validates request bodies and gates chapter generation by readiness", async () => {
    const replies: ReplyInput[] = [];
    const svc = mockServices(replies);
    const app = createApp(svc);

    const dmDid = "did:example:dm";
    const createRes = await app.request("/api/campaigns", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-Acting-Did": dmDid,
      },
      body: JSON.stringify({ title: "Frozen Pass" }),
    });
    const { id: campaignId } = (await createRes.json()) as { id: string };

    // Seed a player-owned character and seat them at the table
    const samDid = "did:example:player-sam" as const;
    await svc.store.putCharacter("char.sam", {
      player: samDid,
      displayName: "Sam",
      drives: ["Protect the valley"],
      createdAt: "2026-01-01T00:00:00Z",
    });
    await writeSheetVersion(svc, "char.sam", {
      character: "at://did:example:player-sam/app.bardcast.character.profile/sam",
      class: "fighter",
      abilities: { strength: 15, dexterity: 12, constitution: 14, intelligence: 8, wisdom: 13, charisma: 10 },
      features: [],
      advancements: [],
      traits: [],
      quirks: [],
      equipment: [],
      createdAt: "2026-01-01T00:00:00Z",
    });
    await takeSeat(svc, { campaignId, did: samDid, characterId: "char.sam" });

    // Unauthenticated prompt fails with 401
    const unauthPrompt = await app.request(`/api/campaigns/${campaignId}/prompts`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Hello?" }),
    });
    expect(unauthPrompt.status).toBe(401);

    // Invalid prompt body (authenticated as DM)
    const badPrompt = await app.request(`/api/campaigns/${campaignId}/prompts`, {
      method: "POST",
      headers: { "content-type": "application/json", "X-Acting-Did": dmDid },
      body: JSON.stringify({ title: "" }), // title min 1
    });
    expect(badPrompt.status).toBe(400);

    // Valid prompt
    const promptRes = await app.request(`/api/campaigns/${campaignId}/prompts`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-Acting-Did": dmDid,
      },
      body: JSON.stringify({
        title: "What do you see in the blizzard?",
        scene: "Wind howls across the ridge.",
      }),
    });
    expect(promptRes.status).toBe(201);

    // Non-DM cannot generate chapters
    const forbiddenChapter = await app.request(`/api/campaigns/${campaignId}/chapters`, {
      method: "POST",
      headers: { "content-type": "application/json", "X-Acting-Did": "did:example:stranger" },
      body: JSON.stringify({ characterIds: ["char.sam"] }),
    });
    expect(forbiddenChapter.status).toBe(403);

    // Generate chapter when not ready returns 409
    const chapterRes = await app.request(`/api/campaigns/${campaignId}/chapters`, {
      method: "POST",
      headers: { "content-type": "application/json", "X-Acting-Did": dmDid },
      body: JSON.stringify({ characterIds: ["char.sam"] }),
    });
    expect(chapterRes.status).toBe(409);
    const err = (await chapterRes.json()) as { error: string };
    expect(err.error).toBe("not_ready");

    // Player uploads reply
    const replyRes = await app.request(`/api/campaigns/${campaignId}/characters/char.sam/reply`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-Acting-Did": "did:example:player-sam",
      },
      body: JSON.stringify({
        promptUri: "at:space/did:web:bardcast.app/app.bardcast.space.campaign/c/did:plc:dm/dev.antiphony.audio.post/p1",
        audioBase64: Buffer.from("fake-audio-bytes").toString("base64"),
        intent: "voice",
      }),
    });
    expect(replyRes.status).toBe(201);
    const replyBody = (await replyRes.json()) as { replyUri: string };
    expect(replyBody.replyUri).toBe("at:space/did:web:bardcast.app/app.bardcast.space.campaign/c/did:plc:dm/dev.antiphony.audio.post/r1");
    // The reply names the CID stored when the prompt was published.
    expect(replies).toHaveLength(1);
    expect(replies[0]).toMatchObject({ promptUri: "at:space/did:web:bardcast.app/app.bardcast.space.campaign/c/did:plc:dm/dev.antiphony.audio.post/p1", promptCid: "bafyp1", space: spaceOfPost("at:space/did:web:bardcast.app/app.bardcast.space.campaign/c/did:plc:dm/dev.antiphony.audio.post/p1") });

    // A reply to a prompt this campaign never published has no CID to name: 404, nothing sent.
    const strayRes = await app.request(`/api/campaigns/${campaignId}/characters/char.sam/reply`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-Acting-Did": "did:example:player-sam",
      },
      body: JSON.stringify({
        promptUri: "at:space/did:web:bardcast.app/app.bardcast.space.campaign/c/did:plc:dm/dev.antiphony.audio.post/unknown",
        audioBase64: Buffer.from("fake-audio-bytes").toString("base64"),
      }),
    });
    expect(strayRes.status).toBe(404);
    expect(replies).toHaveLength(1);
  });

  it("runs session zero for the signed-in player only", async () => {
    const app = createApp(mockServices());
    const alice = { "X-Acting-Did": "did:plc:alice", "content-type": "application/json" };

    expect((await app.request("/api/creations", { method: "POST" })).status).toBe(401);

    const started = await app.request("/api/creations", { method: "POST", headers: alice });
    expect(started.status).toBe(201);
    const { id, creation } = (await started.json()) as { id: string; creation: { turns: Array<{ kind: string }> } };
    expect(creation.turns[0]!.kind).toBe("opener");

    const answered = await app.request(`/api/creations/${id}/answer`, {
      method: "POST",
      headers: alice,
      body: JSON.stringify({ text: "Nobody you'd notice." }),
    });
    expect(answered.status).toBe(200);
    const after = (await answered.json()) as { creation: { turns: Array<{ kind: string; reply?: unknown }> } };
    expect(after.creation.turns.map((t) => t.kind)).toEqual(["opener", "name"]);

    const mallory = { "X-Acting-Did": "did:plc:mallory" };
    expect((await app.request(`/api/creations/${id}`, { headers: mallory })).status).toBe(403);
    expect((await app.request(`/api/creations/${id}/propose`, { method: "POST", headers: alice })).status).toBe(409);
    const badPick = await app.request(`/api/creations/${id}/pick`, {
      method: "POST",
      headers: alice,
      body: JSON.stringify({ attribute: "class", value: "astronaut" }),
    });
    expect(badPick.status).toBe(400);

    const list = (await (await app.request("/api/creations", { headers: alice })).json()) as { creations: unknown[] };
    expect(list.creations).toHaveLength(1);
  });

  it("previews an invite, then seats the character the player brings", async () => {
    const svc = mockServices();
    const app = createApp(svc);
    const T = "2026-10-28T00:00:00Z";
    await svc.store.putCampaign("campaign.thornwood", {
      title: "Thornwood",
      dm: "did:plc:dm",
      party: [],
      startingLevel: 1,
      characterGuidance: "Bring someone with a debt.",
      createdAt: T,
    });
    await startMissingChats(svc);
    await svc.store.createInvite({ code: "ABC123", chatId: "chat.thornwood", createdBy: "did:plc:dm", createdAt: svc.clock().toISOString() });
    await svc.store.putCharacter("char.wren", { player: "did:plc:alice", displayName: "Wren", drives: [], createdAt: T });
    await writeSheetVersion(svc, "char.wren", {
      character: "at://did:plc:alice/app.bardcast.character.profile/wren",
      class: "paladin",
      abilities: { strength: 15, dexterity: 10, constitution: 14, intelligence: 8, wisdom: 12, charisma: 13 },
      features: [],
      advancements: [],
      traits: [],
      quirks: [],
      equipment: [],
      createdAt: T,
    });
    const alice = { "X-Acting-Did": "did:plc:alice", "content-type": "application/json" };

    const preview = await app.request("/api/invites/abc123", { headers: alice });
    expect(await preview.json()).toEqual({
      chatId: "chat.thornwood",
      campaignId: "campaign.thornwood",
      title: "Thornwood",
      startingLevel: 1,
      characterGuidance: "Bring someone with a debt.",
    });

    const joined = await app.request("/api/campaigns/join", {
      method: "POST",
      headers: alice,
      body: JSON.stringify({ code: "ABC123", characterId: "char.wren" }),
    });
    expect(joined.status).toBe(200);
    expect(await joined.json()).toMatchObject({ campaignId: "campaign.thornwood", characterId: "char.wren" });

    const detail = (await (await app.request("/api/campaigns/campaign.thornwood", { headers: alice })).json()) as {
      party: unknown[];
    };
    expect(detail.party).toMatchObject([{ player: "did:plc:alice", id: "char.wren", profile: { displayName: "Wren" } }]);

    expect((await svc.store.listChats("did:plc:alice"))[0]!.members).toMatchObject([{ did: "did:plc:dm", admin: true }, { did: "did:plc:alice", character: "char.wren" }]);

    const mallory = { "X-Acting-Did": "did:plc:mallory", "content-type": "application/json" };
    const stolen = await app.request("/api/campaigns/join", {
      method: "POST",
      headers: mallory,
      body: JSON.stringify({ code: "ABC123", characterId: "char.wren" }),
    });
    expect(stolen.status).toBe(403);
    expect(await svc.store.listChats("did:plc:mallory")).toEqual([]);
  });

  it("returns structured JSON when an upstream Antiphony call fails during character creation", async () => {
    const svc = mockServices();
    svc.antiphony = {
      ...svc.antiphony,
      recording: async () => null,
      requestTranscript: async () => {},
      async ensureSpace() {
        throw new AntiphonyError("missing ANTIPHONY_PLAYBACK_SECRET", 503, "PLAYBACK_SECRET_MISSING");
      },
    };
    const app = createApp(svc);

    const res = await app.request("/api/creations", {
      method: "POST",
      headers: { "X-Acting-Did": "did:plc:alice" },
    });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({
      error: "PLAYBACK_SECRET_MISSING",
      message: "missing ANTIPHONY_PLAYBACK_SECRET",
    });
  });

  it("enforces campaign-space membership on reads and isolates characters across campaigns", async () => {
    const svc = mockServices();
    const app = createApp(svc);
    const T = "2026-01-01T00:00:00Z";
    const dmA = { "X-Acting-Did": "did:plc:dma", "content-type": "application/json" };
    const dmB = { "X-Acting-Did": "did:plc:dmb", "content-type": "application/json" };
    const alice = { "X-Acting-Did": "did:plc:alice", "content-type": "application/json" };
    const outsider = { "X-Acting-Did": "did:plc:outsider", "content-type": "application/json" };

    // Create two separate campaigns
    const { id: campA } = (await (
      await app.request("/api/campaigns", { method: "POST", headers: dmA, body: JSON.stringify({ title: "Table A" }) })
    ).json()) as { id: string };
    const { id: campB } = (await (
      await app.request("/api/campaigns", { method: "POST", headers: dmB, body: JSON.stringify({ title: "Table B" }) })
    ).json()) as { id: string };

    // Seed Alice's character in Table B only
    await svc.store.putCharacter("char.alice", { player: "did:plc:alice", displayName: "Alice", drives: [], createdAt: T });
    await writeSheetVersion(svc, "char.alice", {
      character: "at://did:plc:alice/app.bardcast.character.profile/alice",
      class: "rogue",
      abilities: { strength: 10, dexterity: 16, constitution: 12, intelligence: 13, wisdom: 10, charisma: 14 },
      features: [],
      advancements: [],
      traits: [],
      quirks: [],
      equipment: [],
      createdAt: T,
    });
    await takeSeat(svc, { campaignId: campB, did: "did:plc:alice", characterId: "char.alice" });

    // Unauthenticated campaign list is 401
    expect((await app.request("/api/campaigns")).status).toBe(401);

    // Unauthenticated and non-member reads on Table B are rejected
    for (const path of [
      `/api/campaigns/${campB}`,
      `/api/campaigns/${campB}/prompts`,
      `/api/campaigns/${campB}/characters/char.alice`,
      `/api/campaigns/${campB}/readiness?character=char.alice`,
      `/api/campaigns/${campB}/suggested-prompts?character=char.alice`,
    ]) {
      expect((await app.request(path)).status).toBe(401);
      expect((await app.request(path, { headers: outsider })).status).toBe(403);
      expect((await app.request(path, { headers: alice })).status).toBe(200);
    }

    // DM A cannot reach Alice's character (seated in Table B) via Table A
    expect((await app.request(`/api/campaigns/${campA}/characters/char.alice`, { headers: dmA })).status).toBe(404);
    expect((await app.request(`/api/campaigns/${campA}/readiness?character=char.alice`, { headers: dmA })).status).toBe(403);
    expect(
      (
        await app.request(`/api/campaigns/${campA}/chapters`, {
          method: "POST",
          headers: dmA,
          body: JSON.stringify({ characterIds: ["char.alice"] }),
        })
      ).status,
    ).toBe(403);
  });

  it("never passes an unconsented voice clone to the audio renderer", async () => {
    const svc = mockServices();
    let capturedVoiceRefs: Record<string, unknown> = {};
    svc.audio = {
      async render(input) {
        capturedVoiceRefs = { ...input.voices };
        return { audioRef: "/api/audio/test", durationSeconds: 10 };
      },
      async renderLine() {
        return { audio: new Blob([new Uint8Array([1, 2, 3])], { type: "audio/mpeg" }) };
      },
    };
    const app = createApp(svc);
    const T = "2026-01-01T00:00:00Z";
    const dm = { "X-Acting-Did": "did:plc:dm", "content-type": "application/json" };

    const { id: camp } = (await (
      await app.request("/api/campaigns", { method: "POST", headers: dm, body: JSON.stringify({ title: "Voice Gate" }) })
    ).json()) as { id: string };

    await svc.store.putCharacter("char.alice", { player: "did:plc:alice", displayName: "Alice", drives: [], createdAt: T });
    await writeSheetVersion(svc, "char.alice", {
      character: "at://did:plc:alice/app.bardcast.character.profile/alice",
      class: "bard",
      abilities: { strength: 10, dexterity: 14, constitution: 12, intelligence: 10, wisdom: 12, charisma: 16 },
      features: [],
      advancements: [],
      traits: [],
      quirks: [],
      equipment: [],
      createdAt: T,
    });
    await takeSeat(svc, { campaignId: camp, did: "did:plc:alice", characterId: "char.alice" });
    // Revoked / unconsented voice profile still holding a stale modelRef
    await svc.store.putVoice("did:plc:alice", {
      modelRef: "stale-elevenlabs-voice-id",
      status: "ivc",
      consent: false,
      createdAt: T,
    });

    const gen = await app.request(`/api/campaigns/${camp}/chapters`, {
      method: "POST",
      headers: dm,
      body: JSON.stringify({
        characterIds: ["char.alice"],
        thresholds: { minConfidentTraits: 0, minTraitConfidence: 60, minBehaviorExemplars: 0, requireVoice: false },
      }),
    });
    expect(gen.status).toBe(201);
    expect(capturedVoiceRefs).toEqual({});
  });

  it("returns derived played stats and filtered campaign actions on character detail", async () => {
    const svc = mockServices();
    const T = "2026-01-01T00:00:00Z";
    const baseNarrative = svc.narrative;
    svc.narrative = {
      ...baseNarrative,
      async writeChapter(input) {
        const res = await baseNarrative.writeChapter(input);
        return {
          ...res,
          title: "The Watchtower",
          storyDate: "14 Midwinter",
          checks: [
            {
              characterId: "char.alice",
              label: "spot the lantern",
              ability: "wisdom",
              dc: 12,
              decisionNode: true,
              kind: "check",
              onSuccess: [{ target: "at://char.alice", conditionsAdded: [], conditionsRemoved: [], itemsGained: [], itemsLost: [], itemsChanged: [] }],
              onFailure: [{ target: "at://char.alice", hitPoints: -3, conditionsAdded: ["chilled"], conditionsRemoved: [], itemsGained: [], itemsLost: [], itemsChanged: [] }],
            },
          ],
        };
      },
    };
    const app = createApp(svc);
    const dm = { "X-Acting-Did": "did:plc:dm", "content-type": "application/json" };

    const { id: camp } = (await (
      await app.request("/api/campaigns", { method: "POST", headers: dm, body: JSON.stringify({ title: "Chronicle" }) })
    ).json()) as { id: string };

    await svc.store.putCharacter("char.alice", { player: "did:plc:alice", displayName: "Alice", drives: ["Keep watch"], createdAt: T });
    await writeSheetVersion(svc, "char.alice", {
      character: "at://did:plc:alice/app.bardcast.character.profile/alice",
      class: "fighter",
      abilities: { strength: 16, dexterity: 12, constitution: 14, intelligence: 10, wisdom: 12, charisma: 8 },
      features: [],
      advancements: [],
      traits: [],
      quirks: [],
      equipment: [],
      createdAt: T,
    });
    await takeSeat(svc, { campaignId: camp, did: "did:plc:alice", characterId: "char.alice" });

    const gen = await app.request(`/api/campaigns/${camp}/chapters`, {
      method: "POST",
      headers: dm,
      body: JSON.stringify({
        characterIds: ["char.alice"],
        thresholds: { minConfidentTraits: 0, minTraitConfidence: 60, minBehaviorExemplars: 0, requireVoice: false },
      }),
    });
    expect(gen.status).toBe(201);

    const detailRes = await app.request(`/api/campaigns/${camp}/characters/char.alice`, { headers: dm });
    expect(detailRes.status).toBe(200);
    const detail = (await detailRes.json()) as {
      played: {
        level: number;
        armorClass: number;
        hitPoints: number;
        maxHitPoints: number;
        abilities: Record<string, number>;
        attacks: unknown[];
        items: unknown[];
      } | null;
      actions: Array<{
        uri: string;
        action: { label: string; roll?: { outcome: string } };
        chapterTitle?: string;
        storyDate?: string;
      }>;
    };

    expect(detail.played).not.toBeNull();
    expect(detail.played?.level).toBe(1);
    expect(detail.played?.maxHitPoints).toBeGreaterThan(0);
    expect(detail.played?.hitPoints).toBeLessThanOrEqual(detail.played?.maxHitPoints ?? 0);
    expect(detail.played?.armorClass).toBeGreaterThan(0);
    expect(Object.keys(detail.played?.abilities ?? {})).toEqual([
      "strength",
      "dexterity",
      "constitution",
      "intelligence",
      "wisdom",
      "charisma",
    ]);
    expect(Array.isArray(detail.played?.attacks)).toBe(true);
    expect(Array.isArray(detail.played?.items)).toBe(true);
    expect(detail.actions).toHaveLength(1);
    expect(detail.actions[0]?.chapterTitle).toBe("The Watchtower");
    expect(detail.actions[0]?.storyDate).toBe("14 Midwinter");
    expect(detail.actions[0]?.action.label).toContain("spot the lantern");
    expect(detail.actions[0]?.action.roll?.outcome).toBeDefined();
  });

  it("enforces invite code entropy, expiry, and audio upload limits, and restricts CORS and 500 errors", async () => {
    let now = new Date("2026-01-01T00:00:00Z");
    const svc = mockServices();
    svc.clock = () => now;
    const app = createApp(svc, { allowedOrigins: ["https://bardcast.example"] });
    const dm = { "X-Acting-Did": "did:plc:dm", "content-type": "application/json" };
    const alice = { "X-Acting-Did": "did:plc:alice", "content-type": "application/json" };

    // CORS allows configured origin and refuses arbitrary origins
    const okCors = await app.request("/healthz", { headers: { Origin: "https://bardcast.example" } });
    expect(okCors.headers.get("access-control-allow-origin")).toBe("https://bardcast.example");
    const badCors = await app.request("/healthz", { headers: { Origin: "https://evil.example" } });
    expect(badCors.headers.get("access-control-allow-origin")).toBeNull();

    // Invite codes are 16 hex chars and expire after 14 days
    const { id: camp } = (await (
      await app.request("/api/campaigns", { method: "POST", headers: dm, body: JSON.stringify({ title: "Invites" }) })
    ).json()) as { id: string };
    const { code } = (await (await app.request(`/api/campaigns/${camp}/invites`, { method: "POST", headers: dm })).json()) as {
      code: string;
    };
    expect(code).toMatch(/^[0-9A-F]{16}$/);

    // Duplicate invite code throws rather than silently hijacking
    await expect(svc.store.createInvite({ code, chatId: "chat.other", createdBy: "did:plc:other", createdAt: now.toISOString() })).rejects.toThrow();

    // Advance 15 days -> expired
    now = new Date("2026-01-16T00:00:00Z");
    expect((await app.request(`/api/invites/${code}`, { headers: alice })).status).toBe(404);
    expect(
      (await app.request("/api/campaigns/join", { method: "POST", headers: alice, body: JSON.stringify({ code }) })).status,
    ).toBe(404);

    // Oversized audio upload is rejected with 413 on session-zero answer
    const started = await app.request("/api/creations", { method: "POST", headers: alice });
    const { id: creationId } = (await started.json()) as { id: string };
    const bigForm = new FormData();
    bigForm.append("audio", new Blob([new Uint8Array(MAX_AUDIO_UPLOAD_BYTES + 1)], { type: "audio/webm" }), "too-big.webm");
    const bigRes = await app.request(`/api/creations/${creationId}/answer`, {
      method: "POST",
      headers: { "X-Acting-Did": "did:plc:alice" },
      body: bigForm,
    });
    expect(bigRes.status).toBe(413);

    // Internal errors do not leak raw exception details
    svc.store.listCampaigns = async () => {
      throw new Error("secret-db-connection-string");
    };
    const errRes = await app.request("/api/campaigns", { headers: dm });
    expect(errRes.status).toBe(500);
    const errBody = (await errRes.json()) as { message: string };
    expect(errBody.message).toBe("Internal server error.");
    expect(errBody.message).not.toContain("secret-db");
  });

  it("supports script_only drafting, hides dm_draft from players, exposes plan/script/render to DM, and gates ?story=true to DM", async () => {
    const svc = mockServices();
    const T = "2026-01-01T00:00:00Z";
    const app = createApp(svc);
    const dm = { "X-Acting-Did": "did:plc:dm", "content-type": "application/json" };
    const alice = { "X-Acting-Did": "did:plc:alice", "content-type": "application/json" };

    const { id: camp } = (await (
      await app.request("/api/campaigns", { method: "POST", headers: dm, body: JSON.stringify({ title: "Drafts" }) })
    ).json()) as { id: string };

    await svc.store.putCharacter("char.alice", { player: "did:plc:alice", displayName: "Alice", drives: [], createdAt: T });
    await writeSheetVersion(svc, "char.alice", {
      character: "at://did:plc:alice/app.bardcast.character.profile/alice",
      class: "fighter",
      abilities: { strength: 14, dexterity: 12, constitution: 12, intelligence: 10, wisdom: 10, charisma: 10 },
      features: [],
      advancements: [],
      traits: [],
      quirks: [],
      equipment: [],
      createdAt: T,
    });
    await takeSeat(svc, { campaignId: camp, did: "did:plc:alice", characterId: "char.alice" });

    // Script-only creates a dm_draft chapter at script_ready
    const scriptRes = await app.request(`/api/campaigns/${camp}/chapters`, {
      method: "POST",
      headers: dm,
      body: JSON.stringify({
        characterIds: ["char.alice"],
        mode: "script_only",
        visibility: "dm_draft",
        thresholds: { minConfidentTraits: 0, minTraitConfidence: 60, minBehaviorExemplars: 0, requireVoice: false },
      }),
    });
    expect(scriptRes.status).toBe(201);
    const drafted = (await scriptRes.json()) as { chapterId: string; chapter: { status: string; visibility: string }; renderPlan: { spokenCount: number } };
    expect(drafted.chapter.status).toBe("script_ready");
    expect(drafted.chapter.visibility).toBe("dm_draft");
    expect(drafted.renderPlan.spokenCount).toBeGreaterThan(0);

    // Non-DM cannot see dm_draft/script_ready chapter, nor access plan/script/render
    const playerCamp = (await (await app.request(`/api/campaigns/${camp}`, { headers: alice })).json()) as { chapters: unknown[] };
    expect(playerCamp.chapters).toHaveLength(0);
    expect((await app.request(`/api/campaigns/${camp}/chapters/${drafted.chapterId}/audio`, { headers: alice })).status).toBe(404);
    expect((await app.request(`/api/campaigns/${camp}/chapters/${drafted.chapterId}/plan`, { headers: alice })).status).toBe(403);
    expect((await app.request(`/api/campaigns/${camp}/chapters/${drafted.chapterId}/script`, { method: "PUT", headers: alice, body: JSON.stringify({ title: "Nope" }) })).status).toBe(403);
    expect((await app.request(`/api/campaigns/${camp}/chapters/${drafted.chapterId}/render`, { method: "POST", headers: alice })).status).toBe(403);

    // DM sees chapter, can inspect plan, edit script, render audio, and release to party
    const dmCamp = (await (await app.request(`/api/campaigns/${camp}`, { headers: dm })).json()) as { chapters: unknown[] };
    expect(dmCamp.chapters).toHaveLength(1);
    expect((await app.request(`/api/campaigns/${camp}/chapters/${drafted.chapterId}/plan`, { headers: dm })).status).toBe(200);

    const editRes = await app.request(`/api/campaigns/${camp}/chapters/${drafted.chapterId}/script`, {
      method: "PUT",
      headers: dm,
      body: JSON.stringify({ title: "Edited Draft", script: [{ speaker: "narrator", text: "Quiet snow." }] }),
    });
    expect(editRes.status).toBe(200);

    const renderRes = await app.request(`/api/campaigns/${camp}/chapters/${drafted.chapterId}/render`, {
      method: "POST",
      headers: dm,
      body: JSON.stringify({ visibility: "dm_draft" }),
    });
    expect(renderRes.status).toBe(200);
    expect(((await renderRes.json()) as { chapter: { status: string; title: string } }).chapter).toMatchObject({
      status: "ready",
      title: "Edited Draft",
    });

    // Still hidden from player until released
    const stillHidden = (await (await app.request(`/api/campaigns/${camp}`, { headers: alice })).json()) as { chapters: unknown[] };
    expect(stillHidden.chapters).toHaveLength(0);

    // DM releases to party -> player now sees it
    const releaseRes = await app.request(`/api/campaigns/${camp}/chapters/${drafted.chapterId}/script`, {
      method: "PUT",
      headers: dm,
      body: JSON.stringify({ visibility: "party" }),
    });
    expect(releaseRes.status).toBe(200);
    const visible = (await (await app.request(`/api/campaigns/${camp}`, { headers: alice })).json()) as { chapters: unknown[] };
    expect(visible.chapters).toHaveLength(1);

    // ?story=true runs only for DM
    const dmIdeas = (await (await app.request(`/api/campaigns/${camp}/suggested-prompts?character=char.alice&story=true`, { headers: dm })).json()) as { suggestions: Array<{ intent: string }> };
    expect(dmIdeas.suggestions.some((s) => s.intent === "story")).toBe(true);
    const playerIdeas = (await (await app.request(`/api/campaigns/${camp}/suggested-prompts?character=char.alice&story=true`, { headers: alice })).json()) as { suggestions: Array<{ intent: string }> };
    expect(playerIdeas.suggestions.some((s) => s.intent === "story")).toBe(false);
  });
});

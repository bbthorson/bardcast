import type { Chapter, Prompt } from "@bardcast/domain";
import { PwaEngagementChannel } from "@bardcast/engagement";
import { describe, expect, it, vi } from "vitest";
import { InMemoryStore } from "./adapters/in-memory-store.js";
import { StubAudioRenderer } from "./adapters/stub-audio-renderer.js";
import { StubDecisionModel } from "./adapters/stub-decision-model.js";
import { StubIdentityProvider } from "./adapters/stub-identity-provider.js";
import { StubNarrativeWriter } from "./adapters/stub-narrative-writer.js";
import { StubVoiceCloner } from "./adapters/stub-voice-cloner.js";
import { createApp } from "./app.js";
import type { AntiphonyReply } from "./ports/antiphony-gateway.js";
import type { CoreServices } from "./ports/index.js";
import { generateChapter, ingestReplies, listPromptsWithAnswers } from "./use-cases/index.js";

const WREN = "did:plc:wren";
const BRAM = "did:plc:bram";
const DM = "did:plc:dm";
const CAMPAIGN = "campaign.vigil";
const uri = (id: string) => `at:space/did:web:bardcast.app/app.bardcast.space.campaign/c/did:plc:dm/dev.antiphony.audio.post/${id}`;

async function table(repliesTo: Record<string, string[]>) {
  const store = new InMemoryStore();
  const looked: string[] = [];
  const replies = (promptUri: string): AntiphonyReply[] =>
    (repliesTo[promptUri.split("/").pop()!] ?? []).map((did, i) => ({ uri: `${promptUri}-r${i}`, cid: "c", promptUri, author: did, authorDid: did, createdAt: "2026-01-02T00:00:00Z", transcript: `${did} speaks`, audioUrl: `https://audio.test/${did}` }));
  const svc: CoreServices = {
    store,
    antiphony: {
      recording: async () => null,
      requestTranscript: async () => {},
      deleteReply: async () => {},
      listPrompts: async () => [],
      deletePrompt: async () => true,
      deleteSpace: async () => false,
      ensureSpace: async () => {},
      createPrompt: async () => ({ uri: uri("x"), cid: "c", postId: "x", createdAt: "" }),
      listReplies: async (promptUri) => {
        looked.push(promptUri.split("/").pop()!);
        return replies(promptUri);
      },
      playbackUrl: async () => undefined,
      createReply: async () => uri("reply"),
    },
    narrative: new StubNarrativeWriter(),
    voice: new StubVoiceCloner(),
    audio: new StubAudioRenderer(),
    identity: new StubIdentityProvider(),
    decisions: new StubDecisionModel(),
    engagement: new PwaEngagementChannel({ apiBaseUrl: "http://test", sendPush: async () => {} }),
    clock: () => new Date("2026-01-05T00:00:00Z"),
  };
  await store.putCampaign(CAMPAIGN, { title: "Vigil", dm: DM, party: [`at://${WREN}`, `at://${BRAM}`], createdAt: "2026-01-01T00:00:00Z" } as never);
  const ask = (id: string, day: number, audience: string[] = [], heardBy?: Prompt["heardBy"]) =>
    store.putPrompt(id, {
      campaign: `at://${CAMPAIGN}`,
      title: id,
      audience: audience.map((a) => `at://${a}`),
      intent: "story",
      ...(heardBy ? { heardBy } : {}),
      antiphonyPromptUri: uri(id),
      antiphonyPromptCid: "c",
      createdAt: `2026-01-0${day}T00:00:00.000Z`,
    } as Prompt);
  const answers = async () => Object.fromEntries((await listPromptsWithAnswers(svc, CAMPAIGN, { did: DM, isDm: true })).map((p) => [p.title, p.answers]));
  return { svc, store, ask, answers, looked };
}

describe("who has answered", () => {
  it("splits the players a question asks into answered and waiting", async () => {
    const t = await table({ all: [WREN, "did:plc:stranger"], bram: [WREN] });
    await t.ask("all", 2);
    await t.ask("bram", 3, [BRAM]);
    expect(await t.answers()).toEqual({
      all: { answered: [WREN], waiting: [BRAM] },
      bram: { answered: [], waiting: [BRAM] },
    });
  });

  it("only looks up questions still in play once a chapter is told", async () => {
    const t = await table({});
    await t.ask("old", 1);
    await t.ask("last", 2);
    await t.store.putChapter("ch1", { campaign: `at://${CAMPAIGN}`, index: 1, title: "One", status: "ready", createdAt: "2026-01-03T00:00:00.000Z" } as Chapter);
    const answers = await t.answers();
    // Everyone's newest question stays; the one before it is over.
    expect(answers.old).toBeUndefined();
    expect(answers.last).toBeDefined();
    expect(t.looked).toEqual(["last"]);
  });

  it("does not treat a ready dm_draft chapter as told for players", async () => {
    const t = await table({ old: [WREN] });
    await t.ask("old", 1, [], "party");
    await t.ask("last", 2, [], "party");
    await t.store.putChapter("ch1", {
      campaign: `at://${CAMPAIGN}`,
      index: 1,
      title: "Held Draft",
      status: "ready",
      visibility: "dm_draft",
      createdAt: "2026-01-03T00:00:00.000Z",
    } as Chapter);
    const forPlayer = Object.fromEntries(
      (await listPromptsWithAnswers(t.svc, CAMPAIGN, { did: WREN, isDm: false })).map((p) => [p.title, p.answers]),
    );
    expect(forPlayer.old).toEqual({ answered: [WREN], waiting: [BRAM] });
    expect(forPlayer.last).toBeDefined();
  });

  it("says unknown, not nobody, when Antiphony can't be read", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const t = await table({});
    await t.ask("all", 2);
    t.svc.antiphony.listReplies = async () => {
      throw new Error("down");
    };
    expect(await t.answers()).toEqual({ all: undefined });
    warn.mockRestore();
  });

  it("reports a saved answer as sent even when ingesting it fails", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const t = await table({});
    await t.ask("all", 2);
    t.svc.antiphony.listReplies = async () => {
      throw new Error("down");
    };
    const res = await createApp(t.svc).request(`/api/campaigns/${CAMPAIGN}/characters/${WREN}/reply`, {
      method: "POST",
      headers: { "content-type": "application/json", "X-Acting-Did": WREN },
      body: JSON.stringify({ promptUri: uri("all"), audioBase64: Buffer.from("audio").toString("base64") }),
    });
    expect(res.status).toBe(201);
    await vi.waitFor(async () => expect(await t.store.listFailures()).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "reading" })])));
    logged.mockRestore();
  });
});

describe("who may hear an answer", () => {
  async function setup() {
    const t = await table({ open: [WREN, BRAM], secret: [WREN, BRAM], legacy: [WREN, BRAM], whisper: [BRAM] });
    await t.ask("open", 1, [], "party");
    await t.ask("secret", 2, [], "dm");
    await t.ask("legacy", 3);
    await t.ask("whisper", 4, [BRAM], "dm");
    const app = createApp(t.svc);
    const get = (did: string, path: string) => app.request(`/api/campaigns/${CAMPAIGN}${path}`, { headers: { "X-Acting-Did": did } });
    const hears = async (did: string, id: string) => {
      const res = await get(did, `/answers?promptUri=${encodeURIComponent(uri(id))}`);
      if (res.status !== 200) return res.status;
      return ((await res.json()) as { answers: { characterId: string }[] }).answers.map((a) => a.characterId);
    };
    return { ...t, get, hears };
  }

  it("lets the party hear each other only when the DM opened the question", async () => {
    const { hears } = await setup();
    expect(await hears(WREN, "open")).toEqual([WREN, BRAM]);
    expect(await hears(WREN, "secret")).toEqual([WREN]);
    // Asked before there was a choice: nobody was told, so it stays with the DM.
    expect(await hears(WREN, "legacy")).toEqual([WREN]);
    for (const id of ["open", "secret", "legacy"]) expect(await hears(DM, id)).toEqual([WREN, BRAM]);
    expect(await hears(DM, "whisper")).toEqual([BRAM]);
    expect(await hears("did:plc:stranger", "open")).toBe(403);
  });

  it("doesn't mention a private question to players it wasn't put to", async () => {
    const { get, hears } = await setup();
    const titles = async (did: string) => ((await (await get(did, "/prompts")).json()) as { prompts: { title: string }[] }).prompts.map((p) => p.title);
    expect(await titles(WREN)).toEqual(["open", "secret", "legacy"]);
    expect(await titles(BRAM)).toContain("whisper");
    expect(await titles(DM)).toContain("whisper");
    expect(await hears(WREN, "whisper")).toBe(404);
  });

  it("keeps words said only to the DM off the sheet other players see", async () => {
    const { svc, store, get } = await setup();
    await store.putCharacter(BRAM, { displayName: "Bram", player: BRAM, drives: [], createdAt: "2026-01-01T00:00:00Z" } as never);
    const quotes = async (did: string) => {
      const { behavior } = (await (await get(did, `/characters/${BRAM}`)).json()) as { behavior: { exemplars: string[]; privateExemplars?: string[] } };
      expect(behavior.privateExemplars).toBeUndefined();
      return behavior.exemplars;
    };
    await ingestReplies(svc, { campaignId: CAMPAIGN, characterId: BRAM, antiphonyPromptUri: uri("whisper"), intent: "story" });
    expect(await quotes(BRAM)).toEqual([`${BRAM} speaks`]);
    expect(await quotes(WREN)).toEqual([]);
    expect(await quotes(DM)).toEqual([]);
  });

  it("keeps words said only to the DM away from the chapter writer", async () => {
    const { svc, store } = await setup();
    await store.putCharacter(BRAM, { displayName: "Bram", player: BRAM, drives: [], createdAt: "2026-01-01T00:00:00Z" } as never);
    const heard: string[][] = [];
    svc.narrative.writeChapter = async ({ characters }) => {
      heard.push(characters.flatMap((c) => c.behavior?.exemplars ?? []));
      throw new Error("enough");
    };
    const write = () =>
      generateChapter(svc, { campaignId: CAMPAIGN, characterIds: [BRAM], thresholds: { minConfidentTraits: 0, minTraitConfidence: 0, minBehaviorExemplars: 1, requireVoice: false } }).catch((err: Error) => {
        if (err.message !== "enough") throw err;
      });
    await ingestReplies(svc, { campaignId: CAMPAIGN, characterId: BRAM, antiphonyPromptUri: uri("whisper"), intent: "behavior" });
    await write();
    const behavior = (await store.getBehavior(BRAM))!;
    await store.putBehavior(BRAM, { ...behavior, exemplars: [...behavior.exemplars, "Said at the table."] });
    await write();
    expect(heard).toEqual([[], ["Said at the table."]]);
  });

  it("asks privately unless the DM opens it", async () => {
    const { svc } = await setup();
    const send = async (body: object) =>
      (await (
        await createApp(svc).request(`/api/campaigns/${CAMPAIGN}/prompts`, {
          method: "POST",
          headers: { "content-type": "application/json", "X-Acting-Did": DM },
          body: JSON.stringify({ title: "Q", ...body }),
        })
      ).json()) as Prompt;
    expect((await send({})).heardBy).toBe("dm");
    expect((await send({ heardBy: "party" })).heardBy).toBe("party");
  });
});

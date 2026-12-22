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
import { listPromptsWithAnswers } from "./use-cases/index.js";

const WREN = "did:plc:wren";
const BRAM = "did:plc:bram";
const CAMPAIGN = "campaign.vigil";
const uri = (id: string) => `at://dev.antiphony.audio.post/${id}`;

async function table(repliesTo: Record<string, string[]>) {
  const store = new InMemoryStore();
  const looked: string[] = [];
  const replies = (promptUri: string): AntiphonyReply[] =>
    (repliesTo[promptUri.split("/").pop()!] ?? []).map((did, i) => ({ uri: `${promptUri}-r${i}`, cid: "c", promptUri, author: did, authorDid: did, createdAt: "2026-01-02T00:00:00Z" }));
  const svc: CoreServices = {
    store,
    antiphony: {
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
    engagement: new PwaEngagementChannel({ apiBaseUrl: "http://test", sendPush: async () => {}, promptUrl: (p) => p }),
    clock: () => new Date("2026-01-05T00:00:00Z"),
  };
  await store.putCampaign(CAMPAIGN, { title: "Vigil", dm: "did:plc:dm", party: [`at://${WREN}`, `at://${BRAM}`], createdAt: "2026-01-01T00:00:00Z" } as never);
  const ask = (id: string, day: number, audience: string[] = []) =>
    store.putPrompt(id, {
      campaign: `at://${CAMPAIGN}`,
      title: id,
      audience: audience.map((a) => `at://${a}`),
      intent: "story",
      antiphonyPromptUri: uri(id),
      antiphonyPromptCid: "c",
      createdAt: `2026-01-0${day}T00:00:00.000Z`,
    } as Prompt);
  const answers = async () => Object.fromEntries((await listPromptsWithAnswers(svc, CAMPAIGN)).map((p) => [p.title, p.answers]));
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
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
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
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

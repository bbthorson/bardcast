import { CharacterSheet, joinCampaign, type CharacterProfile, type Campaign } from "@bardcast/domain";
import { describe, expect, it } from "vitest";
import { StubAudioRenderer } from "../adapters/stub-audio-renderer.js";
import { StubDecisionModel } from "../adapters/stub-decision-model.js";
import { StubIdentityProvider } from "../adapters/stub-identity-provider.js";
import { StubNarrativeWriter } from "../adapters/stub-narrative-writer.js";
import { StubVoiceCloner } from "../adapters/stub-voice-cloner.js";
import { InMemoryStore } from "../adapters/in-memory-store.js";
import { PwaEngagementChannel } from "@bardcast/engagement";
import type { CoreServices } from "../ports/index.js";
import type { AntiphonyGateway } from "../ports/antiphony-gateway.js";
import { checkReadiness } from "./check-readiness.js";
import { generateChapter, NotReadyError } from "./generate-chapter.js";
import { ingestReplies } from "./ingest-replies.js";
import { sheetHistory, writeSheetVersion } from "./sheets.js";

/** A fake gateway that returns canned replies — no network. */
function fakeGateway(transcripts: string[]): AntiphonyGateway {
  return {
    async ensureSpace() {},
    async createPrompt(input) {
      return { uri: "at://prompt/1", cid: "bafyprompt", postId: "1", title: input.title, createdAt: "2026-01-01T00:00:00Z" };
    },
    async listReplies(promptUri) {
      return transcripts.map((t, i) => ({
        uri: `at://reply/${i}`,
        cid: `bafyreply${i}`,
        promptUri,
        author: "did:example:alice",
        authorDid: "did:example:alice",
        transcript: t,
        audioUrl: `http://audio/reply-${i}.mp3`,
        createdAt: "2026-01-01T00:00:00Z",
      }));
    },
    async playbackUrl() {
      return undefined;
    },
    async createReply() {
      return "at://dev.antiphony.audio.post/r-test";
    },
  };
}

function services(gateway: AntiphonyGateway): CoreServices {
  return {
    store: new InMemoryStore(),
    antiphony: gateway,
    narrative: new StubNarrativeWriter(),
    voice: new StubVoiceCloner(),
    audio: new StubAudioRenderer(),
    identity: new StubIdentityProvider(),
    decisions: new StubDecisionModel(),
    engagement: new PwaEngagementChannel({
      apiBaseUrl: "http://test",
      sendPush: async () => {},
      promptUrl: (r) => `http://test/play/${r}`,
    }),
    clock: () => new Date("2026-01-01T00:00:00Z"),
  };
}

const CHAR = "char.alice";
const CAMPAIGN = "campaign.thornwood";

async function seedCharacter(svc: CoreServices) {
  const profile: CharacterProfile = { displayName: "Alice the Bold", drives: [], createdAt: "2026-01-01T00:00:00Z" };
  await svc.store.putCharacter(CHAR, profile);
  const campaign: Campaign = {
    title: "Thornwood",
    dm: "did:example:dm",
    party: [`at://${CHAR}`],
    createdAt: "2026-01-01T00:00:00Z",
  };
  await svc.store.putCampaign(CAMPAIGN, campaign);
  // consent must exist before voice can train
  await svc.store.putVoice(CHAR, {
    status: "unlinked",
    consent: true,
    createdAt: "2026-01-01T00:00:00Z",
  });
}

describe("the Bardcast loop", () => {
  it("gates chapter generation until a character has enough signal", async () => {
    const svc = services(fakeGateway(["a", "b"]));
    await seedCharacter(svc);

    const before = await checkReadiness(svc, { campaignId: CAMPAIGN, characterIds: [CHAR] });
    expect(before.ready).toBe(false);

    await expect(
      generateChapter(svc, { campaignId: CAMPAIGN, characterIds: [CHAR] }),
    ).rejects.toBeInstanceOf(NotReadyError);
  });

  it("becomes ready after enough replies are ingested, then generates a chapter", async () => {
    // 8 transcripts → clears behavior exemplars + (3+) voice samples.
    const svc = services(fakeGateway(Array.from({ length: 8 }, (_, i) => `decision ${i}`)));
    await seedCharacter(svc);
    // give the sheet enough confident traits directly (the stub DecisionModel infers none).
    await svc.store.putSeat(CAMPAIGN, CHAR, {
      campaign: `at://${CAMPAIGN}`,
      character: `at://${CHAR}`,
      traits: Array.from({ length: 5 }, (_, i) => ({ name: `t${i}`, confidence: 80 })),
      sourceReplies: [],
      startingLevel: 1,
      startingItems: [],
      advancements: [],
      createdAt: "2026-01-01T00:00:00Z",
    });

    await ingestReplies(svc, {
      campaignId: CAMPAIGN,
      characterId: CHAR,
      antiphonyPromptUri: "at://prompt/1",
      intent: "story",
    });

    const readiness = await checkReadiness(svc, { campaignId: CAMPAIGN, characterIds: [CHAR] });
    expect(readiness.ready).toBe(true);

    const { chapter, events } = await generateChapter(svc, {
      campaignId: CAMPAIGN,
      characterIds: [CHAR],
    });
    expect(chapter.status).toBe("ready");
    expect(chapter.audioRef).toBeTruthy();
    expect(events).toHaveLength(1);
    expect(events[0]?.subject).toBe(`at://${CHAR}`);
  });

  it("keeps a character's seat separate per campaign", async () => {
    const svc = services(fakeGateway([]));
    await seedCharacter(svc);
    const OTHER = "campaign.saltmarsh";
    const sheet = (campaign: string, ac: string) => ({
      campaign: `at://${campaign}`,
      character: `at://${CHAR}`,
      traits: [{ name: "armor class", value: ac, confidence: 90 }],
      sourceReplies: [],
      startingLevel: 1,
      startingItems: [],
      advancements: [],
      createdAt: "2026-01-01T00:00:00Z",
    });
    await svc.store.putSeat(CAMPAIGN, CHAR, sheet(CAMPAIGN, "25"));
    await svc.store.putSeat(OTHER, CHAR, sheet(OTHER, "14"));

    expect((await svc.store.getSeat(CAMPAIGN, CHAR))?.traits[0]?.value).toBe("25");
    expect((await svc.store.getSeat(OTHER, CHAR))?.traits[0]?.value).toBe("14");
  });

  it("starts a fresh seat when a character joins a new campaign, and keeps who they are", async () => {
    const svc = services(fakeGateway(["I'll take the left passage.", "Steady now."]));
    await seedCharacter(svc);
    await svc.store.putSeat(CAMPAIGN, CHAR, {
      campaign: `at://${CAMPAIGN}`,
      character: `at://${CHAR}`,
      traits: [{ name: "armor class", value: "25", confidence: 90 }],
      sourceReplies: ["at://reply/thornwood-1"],
      startingLevel: 1,
      startingItems: [],
      advancements: [],
      createdAt: "2026-01-01T00:00:00Z",
    });
    await ingestReplies(svc, { campaignId: CAMPAIGN, characterId: CHAR, antiphonyPromptUri: "at://prompt/1", intent: "behavior" });
    const behaviorBefore = await svc.store.getBehavior(CHAR);

    const OTHER = "campaign.saltmarsh";
    await ingestReplies(svc, { campaignId: OTHER, characterId: CHAR, antiphonyPromptUri: "at://prompt/2", intent: "sheet" });

    const fresh = await svc.store.getSeat(OTHER, CHAR);
    expect(fresh?.campaign).toBe(`at://${OTHER}`);
    expect(fresh?.character).toBe(`at://${CHAR}`);
    expect(fresh?.traits.find((t) => t.name === "armor class")).toBeUndefined();
    expect(fresh?.sourceReplies).not.toContain("at://reply/thornwood-1");
    // The old campaign's seat is untouched, and the durable behavior model carries over.
    expect((await svc.store.getSeat(CAMPAIGN, CHAR))?.traits[0]?.value).toBe("25");
    expect(behaviorBefore?.exemplars.length).toBeGreaterThan(0);
    expect(await svc.store.getBehavior(CHAR)).toEqual(behaviorBefore);
  });

  it("never writes the player's own sheet while they play", async () => {
    const svc = services(fakeGateway(["I'll take the left passage."]));
    await seedCharacter(svc);
    const sheet = CharacterSheet.parse({
      character: `at://${CHAR}`,
      class: "fighter",
      abilities: { strength: 15, dexterity: 12, constitution: 14, intelligence: 8, wisdom: 13, charisma: 10 },
      advancements: [2, 3, 4].map((level) => ({ level, hitPoints: 6, createdAt: "2026-01-01T00:00:00Z" })),
      createdAt: "2026-01-01T00:00:00Z",
    });
    const sheetRef = await writeSheetVersion(svc, CHAR, sheet);
    const seat = joinCampaign({
      campaign: `at://${CAMPAIGN}`,
      sheet,
      sheetRef,
      startingLevel: 2,
      createdAt: "2026-01-01T00:00:00Z",
    });
    await svc.store.putSeat(CAMPAIGN, CHAR, seat);

    await ingestReplies(svc, { campaignId: CAMPAIGN, characterId: CHAR, antiphonyPromptUri: "at://prompt/1", intent: "story" });

    expect(await sheetHistory(svc, CHAR)).toEqual([{ ref: sheetRef, sheet }]);
    const after = await svc.store.getSeat(CAMPAIGN, CHAR);
    expect(after?.brought?.advancements).toHaveLength(1); // reset to level 2
    expect(after?.sourceReplies).toContain("at://reply/0");
  });

  it("resolves proposed checks with the sheet's modifier and commits actions once ready", async () => {
    const svc = services(fakeGateway(Array.from({ length: 8 }, (_, i) => `decision ${i}`)));
    await seedCharacter(svc);
    const sheet = CharacterSheet.parse({
      character: `at://${CHAR}`,
      class: "fighter",
      abilities: { strength: 18, dexterity: 12, constitution: 14, intelligence: 8, wisdom: 14, charisma: 10 },
      createdAt: "2026-01-01T00:00:00Z",
    });
    const sheetRef = await writeSheetVersion(svc, CHAR, sheet);
    const seat = joinCampaign({
      campaign: `at://${CAMPAIGN}`,
      sheet,
      sheetRef,
      startingLevel: 1,
      createdAt: "2026-01-01T00:00:00Z",
    });
    await svc.store.putSeat(CAMPAIGN, CHAR, {
      ...seat,
      traits: Array.from({ length: 5 }, (_, i) => ({ name: `t${i}`, confidence: 80 })),
    });
    await ingestReplies(svc, {
      campaignId: CAMPAIGN,
      characterId: CHAR,
      antiphonyPromptUri: "at://prompt/1",
      intent: "story",
    });

    const baseWriter = new StubNarrativeWriter();
    svc.narrative = {
      ...baseWriter,
      writeQuestion: (i) => baseWriter.writeQuestion(i),
      writeCard: (i) => baseWriter.writeCard(i),
      reviseCardLine: (i) => baseWriter.reviseCardLine(i),
      async writeChapter(input) {
        const base = await baseWriter.writeChapter(input);
        return {
          ...base,
          checks: [
            {
              characterId: CHAR,
              label: "force the iron gate",
              ability: "strength",
              dc: 10,
              decisionNode: true,
              onSuccess: [{ target: `at://${CHAR}`, conditionsAdded: ["bold"], conditionsRemoved: [], itemsGained: [], itemsLost: [], itemsChanged: [] }],
              onFailure: [{ target: `at://${CHAR}`, hitPoints: -3, conditionsAdded: ["bruised"], conditionsRemoved: [], itemsGained: [], itemsLost: [], itemsChanged: [] }],
            },
          ],
        };
      },
    };

    const { chapter } = await generateChapter(svc, { campaignId: CAMPAIGN, characterIds: [CHAR] });
    expect(chapter.rollLog).toHaveLength(1);
    expect(chapter.rollLog[0]?.ability).toBe("strength");
    expect(chapter.rollLog[0]?.modifier).toBe(4); // STR 18 → +4
    expect(chapter.beats).toHaveLength(1);
    expect(chapter.beats[0]?.decisionNode).toBe(true);
    expect(chapter.beats[0]?.outcome).toBe(chapter.rollLog[0]?.outcome);

    const actions = await svc.store.listActions(CAMPAIGN);
    expect(actions).toHaveLength(1);
    expect(actions[0]?.action.roll).toEqual(chapter.rollLog[0]);

    const updatedSeat = await svc.store.getSeat(CAMPAIGN, CHAR);
    const failed = chapter.rollLog[0]?.outcome === "failure" || chapter.rollLog[0]?.outcome === "critical-failure";
    expect(updatedSeat?.state?.conditions).toEqual(failed ? ["bruised"] : ["bold"]);
  });

  it("does not commit actions if audio rendering fails before the chapter is ready", async () => {
    const svc = services(fakeGateway(Array.from({ length: 8 }, (_, i) => `decision ${i}`)));
    await seedCharacter(svc);
    await svc.store.putSeat(CAMPAIGN, CHAR, {
      campaign: `at://${CAMPAIGN}`,
      character: `at://${CHAR}`,
      traits: Array.from({ length: 5 }, (_, i) => ({ name: `t${i}`, confidence: 80 })),
      sourceReplies: [],
      startingLevel: 1,
      startingItems: [],
      advancements: [],
      createdAt: "2026-01-01T00:00:00Z",
    });
    await ingestReplies(svc, {
      campaignId: CAMPAIGN,
      characterId: CHAR,
      antiphonyPromptUri: "at://prompt/1",
      intent: "story",
    });
    const baseAudio = new StubAudioRenderer();
    svc.audio = {
      async render() {
        throw new Error("render boom");
      },
      renderLine: (i) => baseAudio.renderLine(i),
    };

    await expect(generateChapter(svc, { campaignId: CAMPAIGN, characterIds: [CHAR] })).rejects.toThrow("render boom");
    expect(await svc.store.listActions(CAMPAIGN)).toHaveLength(0);
  });

  it("publishes rendered episode audio into the campaign's Antiphony space as authority", async () => {
    const published: Array<Parameters<AntiphonyGateway["createPrompt"]>[0]> = [];
    const gateway: AntiphonyGateway = {
      ...fakeGateway(Array.from({ length: 8 }, (_, i) => `decision ${i}`)),
      async createPrompt(input) {
        published.push(input);
        return {
          uri: `at:space/did:web:bardcast.app/game.bardcast.space.campaign/${CAMPAIGN}/did:web:bardcast.app/dev.antiphony.audio.post/ep1`,
          cid: "bafyep1",
          postId: "ep1",
          title: input.title,
          createdAt: "2026-01-01T00:00:00Z",
        };
      },
    };
    const svc = services(gateway);
    await seedCharacter(svc);
    await svc.store.putSeat(CAMPAIGN, CHAR, {
      campaign: `at://${CAMPAIGN}`,
      character: `at://${CHAR}`,
      traits: Array.from({ length: 5 }, (_, i) => ({ name: `t${i}`, confidence: 80 })),
      sourceReplies: [],
      startingLevel: 1,
      startingItems: [],
      advancements: [],
      createdAt: "2026-01-01T00:00:00Z",
    });
    await ingestReplies(svc, {
      campaignId: CAMPAIGN,
      characterId: CHAR,
      antiphonyPromptUri: "at://prompt/1",
      intent: "story",
    });
    const baseAudio = new StubAudioRenderer();
    svc.audio = {
      async render(input) {
        const res = await baseAudio.render(input);
        return { ...res, bytes: new Uint8Array([0xff, 0xfb, 0x90, 0x00]) };
      },
      renderLine: (i) => baseAudio.renderLine(i),
    };

    const { chapter } = await generateChapter(svc, { campaignId: CAMPAIGN, characterIds: [CHAR] });
    expect(published).toHaveLength(1);
    expect(published[0]).toMatchObject({
      space: { type: "game.bardcast.space.campaign", skey: CAMPAIGN },
      spaceAuthor: "authority",
      actingDid: "did:example:dm",
    });
    expect(published[0]?.audio).toBeInstanceOf(Blob);
    expect(chapter.antiphonyPostUri).toBe(
      `at:space/did:web:bardcast.app/game.bardcast.space.campaign/${CAMPAIGN}/did:web:bardcast.app/dev.antiphony.audio.post/ep1`,
    );
  });
});

describe("publishing into a space", () => {
  it("puts a campaign's prompt in that campaign's space", async () => {
    const seen: unknown[] = [];
    const gateway = { ...fakeGateway([]), async createPrompt(input: Parameters<AntiphonyGateway["createPrompt"]>[0]) {
      seen.push(input.space);
      return fakeGateway([]).createPrompt(input);
    } };
    const { publishPrompt } = await import("./publish-prompt.js");
    await publishPrompt(services(gateway), {
      promptId: "prompt.thornwood.1",
      campaignId: CAMPAIGN,
      title: "A scar you carry",
      dmDid: "did:example:dm",
      audience: [CHAR],
      audienceDids: ["did:example:alice"],
    });
    expect(seen).toEqual([{ type: "game.bardcast.space.campaign", skey: CAMPAIGN }]);
  });

  it("keeps the prompt's CID with its uri, so a reply can name it", async () => {
    const svc = services(fakeGateway([]));
    const { publishPrompt } = await import("./publish-prompt.js");
    const published = await publishPrompt(svc, {
      promptId: "prompt.thornwood.2",
      campaignId: CAMPAIGN,
      title: "A scar you carry",
      dmDid: "did:example:dm",
      audience: [CHAR],
      audienceDids: ["did:example:alice"],
    });
    expect(published).toMatchObject({ antiphonyPromptUri: "at://prompt/1", antiphonyPromptCid: "bafyprompt" });
    expect(await svc.store.getPrompt("prompt.thornwood.2")).toMatchObject({
      antiphonyPromptUri: "at://prompt/1",
      antiphonyPromptCid: "bafyprompt",
    });
  });
});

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
    recording: async () => null,
    requestTranscript: async () => {},
    deleteReply: async () => {},
    listPrompts: async () => [],
    deletePrompt: async () => true,
    deleteSpace: async () => false,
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
          uri: `at:space/did:web:bardcast.app/app.bardcast.space.campaign/${CAMPAIGN}/did:web:bardcast.app/dev.antiphony.audio.post/ep1`,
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
      space: { type: "app.bardcast.space.campaign", skey: CAMPAIGN },
      spaceAuthor: "authority",
      actingDid: "did:example:dm",
    });
    expect(published[0]?.audio).toBeInstanceOf(Blob);
    expect(chapter.antiphonyPostUri).toBe(
      `at:space/did:web:bardcast.app/app.bardcast.space.campaign/${CAMPAIGN}/did:web:bardcast.app/dev.antiphony.audio.post/ep1`,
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
      heardBy: "party",
    });
    expect(seen).toEqual([{ type: "app.bardcast.space.campaign", skey: CAMPAIGN }]);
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
    });
    expect(published).toMatchObject({ antiphonyPromptUri: "at://prompt/1", antiphonyPromptCid: "bafyprompt" });
    expect(await svc.store.getPrompt("prompt.thornwood.2")).toMatchObject({
      antiphonyPromptUri: "at://prompt/1",
      antiphonyPromptCid: "bafyprompt",
    });
  });
});

describe("Phase 2: script-first two-stage pipeline", () => {
  it("runs Plan -> Resolve -> Draft, excludes DM-only & whisper prompts, edits script, renders with pauses/timings, commits actions once, and announces on release", async () => {
    const order: string[] = [];
    let capturedRoundPrompts: any[] = [];
    let capturedResolvedChecks: any[] = [];
    let capturedRenderInput: any = null;
    const announced: any[] = [];

    const gateway: AntiphonyGateway = {
      ...fakeGateway([]),
      async listReplies(promptUri) {
        if (promptUri === "at://prompt/open") {
          return [
            {
              uri: "at://reply/open-1",
              cid: "bafyr1",
              promptUri,
              author: "did:example:alice",
              authorDid: "did:example:alice",
              transcript: "I step onto the stone first.",
              audioUrl: "http://audio/open.mp3",
              createdAt: "2026-01-01T00:00:00Z",
            },
          ];
        }
        return [
          {
            uri: "at://reply/secret-1",
            cid: "bafyrs1",
            promptUri,
            author: "did:example:alice",
            authorDid: "did:example:alice",
            transcript: "SECRET_MUST_NOT_LEAK",
            audioUrl: "http://audio/secret.mp3",
            createdAt: "2026-01-01T00:00:00Z",
          },
        ];
      },
    };

    const svc = services(gateway);
    svc.engagement = {
      ...svc.engagement,
      async notify(input) {
        announced.push(input);
      },
    };
    await svc.store.putCharacter(CHAR, {
      player: "did:example:alice",
      displayName: "Alice the Bold",
      drives: [],
      createdAt: "2026-01-01T00:00:00Z",
    });
    await svc.store.putCampaign(CAMPAIGN, {
      title: "Thornwood",
      dm: "did:example:dm",
      party: [`at://${CHAR}`],
      createdAt: "2026-01-01T00:00:00Z",
    });
    await svc.store.putVoice("did:example:alice", {
      status: "ivc",
      consent: true,
      modelRef: "el-alice",
      createdAt: "2026-01-01T00:00:00Z",
    });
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
    await svc.store.putBehavior(CHAR, {
      modelRef: null,
      exemplars: Array.from({ length: 8 }, (_, i) => `ex ${i}`),
      sourceReplies: [],
      updatedAt: "2026-01-01T00:00:00Z",
    });

    await svc.store.putPrompt("p-open", {
      campaign: `at://${CAMPAIGN}`,
      title: "Who steps first?",
      audience: [],
      intent: "story",
      heardBy: "party",
      antiphonyPromptUri: "at://prompt/open",
      antiphonyPromptCid: "bafyp-open",
      createdAt: "2026-01-01T00:00:00Z",
    });
    await svc.store.putPrompt("p-dm", {
      campaign: `at://${CAMPAIGN}`,
      title: "Private question?",
      audience: [],
      intent: "story",
      heardBy: "dm",
      antiphonyPromptUri: "at://prompt/dm",
      antiphonyPromptCid: "bafyp-dm",
      createdAt: "2026-01-01T00:00:00Z",
    });
    await svc.store.putPrompt("p-whisper", {
      campaign: `at://${CAMPAIGN}`,
      title: "Whisper?",
      audience: [],
      intent: "story",
      heardBy: "party",
      whisperTo: "did:example:alice",
      antiphonyPromptUri: "at://prompt/whisper",
      antiphonyPromptCid: "bafyp-w",
      createdAt: "2026-01-01T00:00:00Z",
    });

    const baseWriter = new StubNarrativeWriter();
    svc.narrative = {
      ...baseWriter,
      async planChapter(input) {
        order.push("plan");
        capturedRoundPrompts = input.roundPrompts ?? [];
        return {
          title: "First Crossing",
          storyDate: "2 Frostfall",
          povCharacterId: CHAR,
          sceneSetup: "Cold stone bridge.",
          directorIntent: "Build suspense.",
          lockedMoves: [
            { characterId: CHAR, tactic: "Lead.", notice: "Ice.", say: "I step onto the stone first.", holdBack: "", physicalTell: "" },
          ],
          checks: [{ characterId: CHAR, label: "keep footing", ability: "dexterity", dc: 10 }],
          beats: [{ characterId: CHAR, state: "Crossed the bridge.", storyDate: "2 Frostfall" }],
        };
      },
      async writeChapter(input) {
        order.push("draft");
        capturedResolvedChecks = input.resolvedChecks ?? [];
        return {
          title: "First Crossing",
          transcript: "**Narrator:** Cold stone.",
          script: [
            { speaker: "narrator", text: "Cold stone." },
            { speaker: CHAR, text: "“I step onto the stone first.”" },
          ],
          storyDate: "2 Frostfall",
          beats: [{ characterId: CHAR, state: "Crossed the bridge.", storyDate: "2 Frostfall" }],
        };
      },
      writeQuestion: (i) => baseWriter.writeQuestion(i),
      writeCard: (i) => baseWriter.writeCard(i),
      reviseCardLine: (i) => baseWriter.reviseCardLine(i),
    };

    const baseAudio = new StubAudioRenderer();
    svc.audio = {
      async render(input) {
        capturedRenderInput = input;
        return {
          audioRef: "/api/campaigns/campaign.thornwood/chapters/chapter.campaign.thornwood.1/audio",
          durationSeconds: 4,
          durationMs: 4120,
          timings: [
            { index: 0, speaker: "narrator", spoken: true, startMs: 0, endMs: 2000, characterCount: 11 },
            { index: 1, speaker: CHAR, spoken: true, startMs: 2280, endMs: 4120, characterCount: 28 },
          ],
        };
      },
      renderLine: (i) => baseAudio.renderLine(i),
    };

    const { draftChapterScript, updateChapterScript, renderChapterAudio, DEFAULT_CHAPTER_PAUSES } = await import(
      "./generate-chapter.js"
    );

    const drafted = await draftChapterScript(svc, { campaignId: CAMPAIGN, characterIds: [CHAR] });
    expect(order).toEqual(["plan", "draft"]);
    expect(capturedRoundPrompts).toHaveLength(1);
    expect(capturedRoundPrompts[0]?.antiphonyPromptUri).toBe("at://prompt/open");
    expect(JSON.stringify(capturedRoundPrompts)).not.toContain("SECRET_MUST_NOT_LEAK");
    expect(capturedResolvedChecks).toHaveLength(1);
    expect(drafted.chapter.status).toBe("script_ready");
    expect(drafted.chapter.visibility).toBe("dm_draft");
    expect(drafted.chapter.sourcePrompts).toEqual(["at://prompt/open"]);
    expect(drafted.chapter.pendingActions).toHaveLength(1);
    expect(drafted.renderPlan.spokenCount).toBe(2);
    expect(await svc.store.listActions(CAMPAIGN)).toHaveLength(0);

    // Edit script while in script_ready
    const edited = await updateChapterScript(svc, {
      campaignId: CAMPAIGN,
      chapterId: drafted.chapterId,
      title: "First Crossing (Edited)",
      script: [{ speaker: "narrator", text: "Warm dusk." }, { speaker: CHAR, text: "Watch the railing." }],
    });
    expect(edited.chapter.title).toBe("First Crossing (Edited)");
    expect(edited.chapter.transcript).toContain("Alice the Bold");

    // Render as dm_draft -> actions committed once, no announcement yet
    const rendered = await renderChapterAudio(svc, {
      campaignId: CAMPAIGN,
      chapterId: drafted.chapterId,
      visibility: "dm_draft",
    });
    expect(capturedRenderInput.pauses).toEqual(DEFAULT_CHAPTER_PAUSES);
    expect(capturedRenderInput.stripDialogueQuotes).toBe(true);
    expect(rendered.chapter.status).toBe("ready");
    expect(rendered.chapter.durationMs).toBe(4120);
    expect(rendered.chapter.timings).toHaveLength(2);
    expect(rendered.chapter.pendingActions).toBeUndefined();
    expect(await svc.store.listActions(CAMPAIGN)).toHaveLength(1);
    expect(announced).toHaveLength(0);

    // Re-render does not double-commit actions
    await renderChapterAudio(svc, {
      campaignId: CAMPAIGN,
      chapterId: drafted.chapterId,
      visibility: "dm_draft",
    });
    expect(await svc.store.listActions(CAMPAIGN)).toHaveLength(1);

    // Release dm_draft -> party triggers episode announcement
    const released = await updateChapterScript(svc, {
      campaignId: CAMPAIGN,
      chapterId: drafted.chapterId,
      visibility: "party",
    });
    expect(released.chapter.visibility).toBe("party");
    expect(announced).toHaveLength(1);
  });

  it("clamps lethal failure damage to a non-lethal setback and appends story suggestions", async () => {
    const svc = services(fakeGateway(Array.from({ length: 8 }, (_, i) => `decision ${i}`)));
    await seedCharacter(svc);
    const sheet = CharacterSheet.parse({
      character: `at://${CHAR}`,
      class: "wizard",
      abilities: { strength: 8, dexterity: 10, constitution: 10, intelligence: 16, wisdom: 12, charisma: 10 },
      createdAt: "2026-01-01T00:00:00Z",
    });
    const sheetRef = await writeSheetVersion(svc, CHAR, sheet);
    const seat = joinCampaign({ campaign: `at://${CAMPAIGN}`, sheet, sheetRef, startingLevel: 1, createdAt: "2026-01-01T00:00:00Z" });
    await svc.store.putSeat(CAMPAIGN, CHAR, {
      ...seat,
      traits: Array.from({ length: 5 }, (_, i) => ({ name: `t${i}`, confidence: 80 })),
    });
    await ingestReplies(svc, { campaignId: CAMPAIGN, characterId: CHAR, antiphonyPromptUri: "at://prompt/1", intent: "story" });

    const baseWriter = new StubNarrativeWriter();
    svc.narrative = {
      ...baseWriter,
      async writeChapter(input) {
        const base = await baseWriter.writeChapter(input);
        return {
          ...base,
          checks: [
            {
              characterId: CHAR,
              label: "impossible leap",
              ability: "strength",
              dc: 35, // guaranteed failure unless nat 20
              onFailure: [
                { target: `at://${CHAR}`, hitPoints: -99, conditionsAdded: [], conditionsRemoved: [], itemsGained: [], itemsLost: [], itemsChanged: [] },
              ],
            },
          ],
        };
      },
      writeQuestion: (i) => baseWriter.writeQuestion(i),
      writeCard: (i) => baseWriter.writeCard(i),
      reviseCardLine: (i) => baseWriter.reviseCardLine(i),
      suggestPrompts: (i) => baseWriter.suggestPrompts(i),
    };

    const { draftChapterScript, renderChapterAudio } = await import("./generate-chapter.js");
    const drafted = await draftChapterScript(svc, { campaignId: CAMPAIGN, characterIds: [CHAR] });
    const roll = drafted.chapter.rollLog[0]!;
    if (roll.outcome !== "critical-success") {
      expect(drafted.chapter.pendingActions?.[0]?.effects[0]?.hitPoints).toBeGreaterThan(-6);
      expect(drafted.chapter.pendingActions?.[0]?.effects[0]?.conditionsAdded).toContain("battered");
      await renderChapterAudio(svc, { campaignId: CAMPAIGN, chapterId: drafted.chapterId, visibility: "party" });
      expect((await svc.store.getSeat(CAMPAIGN, CHAR))?.state?.hitPoints).toBe(1);
    }

    const { suggestPrompts } = await import("./suggest-prompts.js");
    const withStory = await suggestPrompts(svc, { campaignId: CAMPAIGN, characterIds: [CHAR], includeStory: true });
    expect(withStory.some((s) => s.intent === "story")).toBe(true);
    const withoutStory = await suggestPrompts(svc, { campaignId: CAMPAIGN, characterIds: [CHAR], includeStory: false });
    expect(withoutStory.some((s) => s.intent === "story")).toBe(false);
  });
});

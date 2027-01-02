import { MAX_MOMENTS, withoutOwnMoment, type Chapter, type PartyReadiness, type Place } from "@bardcast/domain";
import { PwaEngagementChannel } from "@bardcast/engagement";
import { beforeEach, describe, expect, it } from "vitest";
import { InMemoryStore } from "../adapters/in-memory-store.js";
import { StubAudioRenderer } from "../adapters/stub-audio-renderer.js";
import { StubDecisionModel } from "../adapters/stub-decision-model.js";
import { StubIdentityProvider } from "../adapters/stub-identity-provider.js";
import { StubNarrativeWriter } from "../adapters/stub-narrative-writer.js";
import { StubVoiceCloner } from "../adapters/stub-voice-cloner.js";
import { createApp } from "../app.js";
import type { CoreServices, StoryPromptIdea, SuggestPromptsWriterInput } from "../ports/index.js";
import { addMoment, changeMoment, currentPlace, describePlace, draftMoments, openPlace, placeForPlayer, removeMoment, swapMoment } from "./places.js";
import { publishPrompt } from "./publish-prompt.js";

const TABLE = "campaign.greybridge";
const DM = "did:plc:dm" as const;
const WREN = "did:plc:wren" as const;
const CADOC = "did:plc:cadoc" as const;

const idea = (over: Partial<StoryPromptIdea> = {}): StoryPromptIdea => ({
  title: "What are you drinking to?",
  scene: "A drink nobody ordered.",
  characterId: "",
  intent: "story",
  rationale: "",
  ...over,
});

class Writer extends StubNarrativeWriter {
  asked: SuggestPromptsWriterInput[] = [];
  next: () => StoryPromptIdea[] = () => [];
  override async suggestPrompts(input: SuggestPromptsWriterInput) {
    this.asked.push(input);
    return this.next();
  }
}

let svc: CoreServices;
let writer: Writer;
let pushes: Array<{ to: string; title: string; tag: string }>;
let asked: Array<{ title: string; space?: string | undefined }>;
let now: string;
let failOn: string | null;

beforeEach(async () => {
  writer = new Writer();
  pushes = [];
  asked = [];
  failOn = null;
  now = "2026-12-22T10:00:00.000Z";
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
      createPrompt: async (input) => {
        if (input.title === failOn) throw new Error("antiphony is down");
        asked.push({ title: input.title, space: JSON.stringify(input.space) });
        return { uri: `at://prompt/${asked.length}`, cid: `cid${asked.length}`, postId: "p", title: input.title, createdAt: now };
      },
      listReplies: async () => [],
      playbackUrl: async () => undefined,
      createReply: async () => "at://unused/1",
    },
    narrative: writer,
    voice: new StubVoiceCloner(),
    audio: new StubAudioRenderer(),
    identity: new StubIdentityProvider(),
    decisions: new StubDecisionModel(),
    engagement: new PwaEngagementChannel({ apiBaseUrl: "http://test", sendPush: async ({ to, title, tag }) => void pushes.push({ to, title, tag }) }),
    clock: () => new Date(now),
  };
  await svc.store.putCharacter(WREN, { player: WREN, displayName: "Wren", drives: [], createdAt: now });
  await svc.store.putCharacter(CADOC, { player: CADOC, displayName: "Cadoc", drives: [], createdAt: now });
  await svc.store.putCampaign(TABLE, { title: "Greybridge", dm: DM, party: [`at://${WREN}`, `at://${CADOC}`], createdAt: now });
});

const chapter = (createdAt: string, over: Partial<Chapter> = {}): Chapter => ({
  campaign: `at://${TABLE}`,
  index: 1,
  title: "The Iron Ring",
  status: "ready",
  script: [],
  rollLog: [],
  beats: [],
  createdAt,
  ...over,
});

const missing = (place: Place) => withoutOwnMoment(place, [WREN, CADOC].map((id) => ({ id, player: id })));
const own = (id: string, title = `For ${id}`) => ({ title, audience: [id], heardBy: "party" as const, intent: "story" as const });

describe("where the party is", () => {
  it("starts at the tavern without anyone setting it up, and stores nothing to say so", async () => {
    const place = await currentPlace(svc, TABLE);
    expect(place).toMatchObject({ template: "tavern", name: "The Lantern", index: 0, moments: [] });
    expect(missing(place)).toEqual([WREN, CADOC]);
    expect(await svc.store.listPlaces(TABLE)).toEqual([]);
  });

  it("is a camp for a campaign that already has chapters", async () => {
    await svc.store.putChapter("c1", chapter("2026-12-01T00:00:00Z"));
    expect((await currentPlace(svc, TABLE)).template).toBe("camp");
  });

  it("becomes a camp once a chapter written since it opened reaches the party", async () => {
    await addMoment(svc, TABLE, own(WREN));
    await addMoment(svc, TABLE, own(CADOC));
    await openPlace(svc, { campaignId: TABLE, dmDid: DM });

    await svc.store.putChapter("c1", chapter("2026-12-23T00:00:00Z", { visibility: "dm_draft" }));
    expect((await currentPlace(svc, TABLE)).template).toBe("tavern");

    await svc.store.putChapter("c1", chapter("2026-12-23T00:00:00Z", { visibility: "party" }));
    expect((await currentPlace(svc, TABLE))).toMatchObject({ template: "camp", index: 1, moments: [] });
    expect(await placeForPlayer(svc, { campaignId: TABLE, did: WREN })).toBeNull();
  });
});

describe("drafting", () => {
  it("tells the writer about the place, what the DM wants, and who has nothing yet", async () => {
    await describePlace(svc, TABLE, { aim: "I want them nervous." });
    await addMoment(svc, TABLE, own(WREN));
    writer.next = () => [idea({ characterId: CADOC, spot: "stairs" })];
    await draftMoments(svc, TABLE);

    const input = writer.asked[0]!;
    expect(input.place).toMatchObject({ name: "The Lantern", aim: "I want them nervous." });
    expect(input.place?.spots.map((s) => s.id)).toContain("bar");
    expect(input.spotlight?.map((s) => s.characterId)).toEqual([CADOC]);
    expect(input.recentPrompts.map((p) => p.title)).toContain(`For ${WREN}`);
  });

  it("puts each idea at its spot, and what's said in the corner stays with the DM", async () => {
    writer.next = () => [idea({ characterId: WREN, spot: "corner" }), idea({ characterId: CADOC, spot: "bar" }), idea({ spot: "nowhere" })];
    const place = await draftMoments(svc, TABLE);
    expect(place.moments.map((m) => [m.spot, m.heardBy, m.status])).toEqual([
      ["corner", "dm", "draft"],
      ["bar", "party", "draft"],
      ["game", "party", "draft"],
    ]);
    expect(missing(place)).toEqual([]);
  });

  it("finds something for everyone even when the writer can't be reached", async () => {
    writer.next = () => {
      throw new Error("overloaded");
    };
    const place = await draftMoments(svc, TABLE);
    expect(missing(place)).toEqual([]);
    expect(new Set(place.moments.map((m) => m.title)).size).toBe(2);
  });

  it("never stands in with a question this campaign has already asked", async () => {
    const first = (await draftMoments(svc, TABLE)).moments;
    expect(first.every((m) => m.scene)).toBe(true);
    for (const m of first) await changeMoment(svc, TABLE, m.id, { status: "kept" });
    await openPlace(svc, { campaignId: TABLE, dmDid: DM });
    await svc.store.putChapter("c1", chapter("2026-12-23T00:00:00Z", { visibility: "party" }));
    const second = (await draftMoments(svc, TABLE)).moments.map((m) => m.title);
    expect(second.filter((title) => first.some((m) => m.title === title))).toEqual([]);
  });

  it("adds to what's there, up to a full room", async () => {
    writer.next = () => Array.from({ length: 5 }, (_, i) => idea({ title: `Idea ${writer.asked.length}.${i}` }));
    let count = 0;
    while (count < MAX_MOMENTS) {
      const next = (await draftMoments(svc, TABLE)).moments.length;
      expect(next).toBeGreaterThan(count);
      count = next;
    }
    expect(count).toBe(MAX_MOMENTS);
    await expect(draftMoments(svc, TABLE)).rejects.toMatchObject({ code: "conflict" });
  });

  it("swaps one for another idea at the same spot, for the same person", async () => {
    writer.next = () => [idea({ characterId: WREN, spot: "door", title: "First" })];
    const place = await draftMoments(svc, TABLE);
    const id = place.moments.find((m) => m.title === "First")!.id;
    await changeMoment(svc, TABLE, id, { status: "kept" });

    writer.next = () => [idea({ title: "Second", scene: "" })];
    const swapped = (await swapMoment(svc, TABLE, id)).moments.find((m) => m.id === id);
    expect(swapped).toMatchObject({ title: "Second", spot: "door", audience: [WREN], status: "draft" });
    expect(swapped?.scene).toBeUndefined();
    expect(writer.asked.at(-1)?.place?.spots.map((s) => s.id)).toEqual(["door"]);

    writer.next = () => [];
    await expect(swapMoment(svc, TABLE, id)).rejects.toMatchObject({ code: "unavailable" });
  });

  it("refuses a spot this place doesn't have, or someone who isn't in the party", async () => {
    await expect(addMoment(svc, TABLE, { ...own(WREN), spot: "fire" })).rejects.toMatchObject({ code: "invalid" });
    await expect(addMoment(svc, TABLE, own("did:plc:stranger"))).rejects.toMatchObject({ code: "invalid" });
  });
});

describe("opening the doors", () => {
  it("waits until everyone has something of their own that the DM kept", async () => {
    await expect(openPlace(svc, { campaignId: TABLE, dmDid: DM })).rejects.toMatchObject({ code: "conflict" });
    await addMoment(svc, TABLE, own(WREN));
    const place = await addMoment(svc, TABLE, own(CADOC));
    const cadocs = place.moments[1]!.id;
    await changeMoment(svc, TABLE, cadocs, { status: "draft" });
    await expect(openPlace(svc, { campaignId: TABLE, dmDid: DM })).rejects.toThrow(/Cadoc/);
    expect(asked).toEqual([]);
  });

  it("opens to an empty party, so the first to join has something to do", async () => {
    await svc.store.putCampaign(TABLE, { title: "Greybridge", dm: DM, party: [], createdAt: now });
    await addMoment(svc, TABLE, { ...own(WREN), audience: [] });
    await openPlace(svc, { campaignId: TABLE, dmDid: DM });
    await svc.store.putCampaign(TABLE, { title: "Greybridge", dm: DM, party: [`at://${WREN}`], createdAt: now });
    expect((await placeForPlayer(svc, { campaignId: TABLE, did: WREN }))?.moments).toHaveLength(1);
  });

  it("asks what was kept, leaves drafts alone, and alerts each player once", async () => {
    await addMoment(svc, TABLE, own(WREN));
    await addMoment(svc, TABLE, own(CADOC));
    await addMoment(svc, TABLE, { ...own(WREN), title: "For everyone", audience: [] });
    writer.next = () => [idea({ title: "Not approved" })];
    await draftMoments(svc, TABLE);

    const place = await openPlace(svc, { campaignId: TABLE, dmDid: DM });
    expect(asked.map((a) => a.title)).toEqual([`For ${WREN}`, `For ${CADOC}`, "For everyone"]);
    expect(place.openedAt).toBe(now);
    expect(pushes.map((p) => [p.to, p.title])).toEqual([
      [WREN, "The Lantern is open"],
      [CADOC, "The Lantern is open"],
    ]);
  });

  it("carries on from where it failed instead of asking twice", async () => {
    await addMoment(svc, TABLE, own(WREN, "one"));
    await addMoment(svc, TABLE, own(CADOC, "two"));
    failOn = "two";
    await expect(openPlace(svc, { campaignId: TABLE, dmDid: DM })).rejects.toThrow("antiphony is down");
    failOn = null;
    await openPlace(svc, { campaignId: TABLE, dmDid: DM });
    expect(asked.map((a) => a.title)).toEqual(["one", "two"]);
  });

  it("puts in what's kept later, and won't change what players can see", async () => {
    await addMoment(svc, TABLE, own(WREN));
    await addMoment(svc, TABLE, own(CADOC));
    const place = await openPlace(svc, { campaignId: TABLE, dmDid: DM });
    const seen = place.moments[0]!.id;
    await expect(changeMoment(svc, TABLE, seen, { title: "Changed" })).rejects.toMatchObject({ code: "conflict" });
    await expect(removeMoment(svc, TABLE, seen)).rejects.toMatchObject({ code: "conflict" });

    pushes = [];
    await addMoment(svc, TABLE, own(WREN, "later"));
    await openPlace(svc, { campaignId: TABLE, dmDid: DM });
    expect(asked.map((a) => a.title).at(-1)).toBe("later");
    expect(pushes.map((p) => p.to)).toEqual([WREN]);
  });
});

describe("alerts", () => {
  it("keeps a private question, and who told a secret, off the lock screen", async () => {
    const sent: Array<{ kind: string; title: string; body: string }> = [];
    const channel = new PwaEngagementChannel({ apiBaseUrl: "http://test", sendPush: async ({ kind, title, body }) => void sent.push({ kind, title, body }) });
    svc.engagement = channel;
    const ask = { campaignId: TABLE, title: "Who are you lying to?", dmDid: DM, audience: [WREN] };
    await publishPrompt(svc, { ...ask, promptId: "p1", heardBy: "dm" });
    await publishPrompt(svc, { ...ask, promptId: "p2", heardBy: "party" });
    await channel.notify({ about: "secret", ref: "s", campaignTitle: "Greybridge", url: "/", audience: [DM] });
    expect(sent).toEqual([
      { kind: "question", title: "Your DM has a question for you", body: "Greybridge" },
      { kind: "question", title: "Your DM has a question for you", body: "Greybridge: Who are you lying to?" },
      { kind: "secret", title: "A player told you a secret", body: "Greybridge" },
    ]);
  });
});

describe("over HTTP", () => {
  const as = (did: string) => ({ "X-Acting-Did": did, "content-type": "application/json" });
  const path = `/api/campaigns/${TABLE}/place`;

  it("never shows a player a draft, the DM's aim, or a moment meant for someone else", async () => {
    const app = createApp(svc);
    const put = await app.request(path, { method: "PUT", headers: as(DM), body: JSON.stringify({ aim: "Secret plan" }) });
    expect(put.status).toBe(200);
    for (const [title, id] of [["wren's", WREN], ["cadoc's", CADOC]] as const) {
      const res = await app.request(`${path}/moments`, { method: "POST", headers: as(DM), body: JSON.stringify({ title, audience: [id], heardBy: "dm", spot: "corner" }) });
      expect(res.status).toBe(200);
    }
    expect(await (await app.request(path, { headers: as(WREN) })).json()).toEqual({ place: null });

    expect((await app.request(`${path}/open`, { method: "POST", headers: as(DM) })).status).toBe(200);
    writer.next = () => [idea({ title: "A draft" })];
    await app.request(`${path}/draft`, { method: "POST", headers: as(DM) });

    const seen = await (await app.request(path, { headers: as(WREN) })).json();
    expect(seen).toEqual({ place: { template: "tavern", name: "The Lantern", moments: [{ spot: "corner", promptUri: "at://prompt/1" }] } });
  });

  it("lets only the DM change it, and says what's wrong", async () => {
    const app = createApp(svc);
    expect((await app.request(`${path}/draft`, { method: "POST", headers: as(WREN) })).status).toBe(403);
    expect((await app.request(path, { headers: as("did:plc:stranger") })).status).toBe(403);
    expect((await app.request(`${path}/open`, { method: "POST", headers: as(DM) })).status).toBe(409);
    expect((await app.request(`${path}/moments/nope`, { method: "DELETE", headers: as(DM) })).status).toBe(404);
    expect((await app.request(path, { method: "PUT", headers: as(DM), body: JSON.stringify({ name: "" }) })).status).toBe(400);
  });

  it("keeps one readiness level for the whole campaign, which only the DM sets", async () => {
    const app = createApp(svc);
    const rules = `/api/campaigns/${TABLE}/rules`;
    const behaviorAs = async (did: string) => {
      const res = await app.request(`/api/campaigns/${TABLE}/readiness?character=${WREN}`, { headers: as(did) });
      return ((await res.json()) as PartyReadiness).perCharacter[WREN]!.behavior.detail;
    };
    expect(await behaviorAs(WREN)).toBe("0/1 behavior exemplars");
    const body = JSON.stringify({ readiness: "standard" });
    expect((await app.request(rules, { method: "PUT", headers: as(WREN), body })).status).toBe(403);
    expect((await app.request(rules, { method: "PUT", headers: as(DM), body })).status).toBe(200);
    expect([await behaviorAs(WREN), await behaviorAs(DM)]).toEqual(["0/8 behavior exemplars", "0/8 behavior exemplars"]);
    expect((await app.request(rules, { method: "PUT", headers: as(DM), body: JSON.stringify({ readiness: "psychic" }) })).status).toBe(400);
  });

  it("changes only the fields it's sent", async () => {
    const app = createApp(svc);
    const place = await addMoment(svc, TABLE, { ...own(WREN), heardBy: "dm", spot: "stairs" });
    const res = await app.request(`${path}/moments/${place.moments[0]!.id}`, { method: "PUT", headers: as(DM), body: JSON.stringify({ title: "Reworded" }) });
    expect(((await res.json()) as { place: typeof place }).place.moments[0]).toMatchObject({ title: "Reworded", audience: [WREN], heardBy: "dm", spot: "stairs", status: "kept" });
  });
});

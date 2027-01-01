import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgliteSqlClient } from "./client.js";
import { runMigrations, seedGawainCampaign } from "./migrate.js";
import { PostgresStore } from "./postgres-store.js";
import type { SqlClient } from "../../ports/sql-client.js";

describe("PostgresStore & AT-Proto Stores (PGlite in-process)", () => {
  let pglite: PGlite;
  let sql: SqlClient;
  let store: PostgresStore;
  const rows = <T>(text: string) => sql.query<T>(text);

  beforeAll(async () => {
    pglite = new PGlite();
    sql = pgliteSqlClient(pglite);
    await runMigrations(sql);

    store = new PostgresStore(sql);
  });

  afterAll(async () => {
    await pglite.close();
  });

  it("seeds the Gawain starter campaign and reads it back", async () => {
    await seedGawainCampaign(store);
    const campaign = await store.getCampaign("gawain-green-knight");
    expect(campaign).not.toBeNull();
    expect(campaign?.title).toBe("Sir Gawain and the Green Knight");
    expect(campaign?.party).toHaveLength(4);

    const gawain = await store.getCharacter("gawain");
    expect(gawain).not.toBeNull();
    expect(gawain?.displayName).toBe("Sir Gawain");

    const sheet = await store.getSeat("gawain-green-knight", "gawain");
    expect(sheet).not.toBeNull();
    expect(sheet?.traits.length).toBeGreaterThan(0);
  });

  it("handles campaigns, filtering by DID, and invites", async () => {
    const campaignId = "campaign.test-1";
    const now = new Date().toISOString();
    await store.putCampaign(campaignId, {
      title: "The Thornwood Trial",
      dm: "did:example:dm-alice" as any,
      party: ["at://did:example:player-bob" as any],
      createdAt: now,
    });

    const read = await store.getCampaign(campaignId);
    expect(read?.title).toBe("The Thornwood Trial");

    // List by DM DID
    const dmCampaigns = await store.listCampaigns({ did: "did:example:dm-alice" });
    expect(dmCampaigns.some((c) => c.id === campaignId)).toBe(true);

    // List by Player DID
    const playerCampaigns = await store.listCampaigns({ did: "did:example:player-bob" });
    expect(playerCampaigns.some((c) => c.id === campaignId)).toBe(true);

    // Invites
    await store.createInvite("INVITE123", campaignId, "did:example:dm-alice");
    const invite = await store.getInvite("INVITE123");
    expect(invite).toMatchObject({
      code: "INVITE123",
      campaignId,
      createdBy: "did:example:dm-alice",
    });

    await store.deleteInvite("INVITE123");
    expect(await store.getInvite("INVITE123")).toBeNull();
    for (const code of ["A1", "A2"]) await store.createInvite(code, campaignId, "did:example:dm-alice");
    await store.deleteInvites(campaignId);
    expect([await store.getInvite("A1"), await store.getInvite("A2")]).toEqual([null, null]);
  });

  it("forgets a deleted campaign everywhere, and nothing of another's", async () => {
    const tables = await rows<{ name: string }>("SELECT table_name AS name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'campaign_id'");
    expect(tables.length).toBeGreaterThan(10);
    for (const id of ["campaign.going", "campaign.staying"]) {
      await store.putCampaign(id, { title: id, dm: "did:example:dm-going" as any, party: [], createdAt: "2027-01-01T00:00:00.000Z" });
      for (const { name } of tables) {
        const columns = await rows<{ name: string; type: string }>(`SELECT column_name AS name, data_type AS type FROM information_schema.columns WHERE table_name = '${name}'`);
        const values = columns.map((c) => (c.name === "campaign_id" ? id : c.type === "integer" ? 1 : c.type === "boolean" ? false : c.type === "jsonb" ? JSON.stringify({ antiphonyPromptUri: `question of ${id}`, in: name, id }) : c.type.startsWith("timestamp") ? "2027-01-02T00:00:00.000Z" : `${name} of ${id}`));
        await sql.query(`INSERT INTO ${name} (${columns.map((c) => c.name).join(", ")}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(", ")})`, values);
      }
      await store.claimQuestionCopy(`question of ${id}`, "did:example:p", { promptUri: "copy", promptCid: "c", createdAt: "2027-01-01T00:00:00.000Z" });
    }
    const due = async (before: string) => (await store.listDeletedBefore(before)).map((d) => d.id).sort();
    expect([await due("2027-01-02T00:00:00.000Z"), await due("2027-01-02T00:00:01.000Z")]).toEqual([[], ["campaign.going", "campaign.staying"]]);

    await store.forgetCampaign("campaign.going");
    for (const { name } of tables) expect([name, await rows(`SELECT campaign_id FROM ${name} WHERE campaign_id IN ('campaign.going', 'campaign.staying')`)]).toEqual([name, [{ campaign_id: "campaign.staying" }]]);
    expect(await rows("SELECT id FROM campaigns WHERE id IN ('campaign.going', 'campaign.staying')")).toEqual([{ id: "campaign.staying" }]);
    expect([(await store.listQuestionCopies("question of campaign.going")).size, (await store.listQuestionCopies("question of campaign.staying")).size]).toEqual([0, 1]);
    await store.forgetCampaign("campaign.staying");
  });

  it("lists a campaign's spaces at Antiphony, and its lines to the DM", async () => {
    const whisper = { promptUri: "line", promptCid: "c", createdAt: "2027-01-01T00:00:00.000Z" };
    await store.claimSpaceKey({ did: "did:example:k", campaignId: "campaign.keys" }, "key-1");
    await store.claimSpaceKey({ did: "did:example:k" }, "key-2");
    await store.claimWhisper("campaign.keys", "table", whisper);
    expect(await store.listSpaceKeys("campaign.keys")).toEqual([{ did: "did:example:k", key: "key-1" }]);
    expect(await store.listWhispers("campaign.keys")).toEqual([{ whose: "table", whisper }]);
    await store.deleteSpaceKey("key-1");
    expect([await store.listSpaceKeys("campaign.keys"), await store.findSpaceKey("key-2")]).toEqual([[], { did: "did:example:k" }]);
  });

  it("hides a deleted campaign, whoever saves it afterwards, until it's brought back", async () => {
    const [id, dm, player] = ["campaign.deleted", "did:example:dm-del", "did:example:player-del"];
    const campaign = { title: "Gone", dm: dm as any, party: [`at://${player}` as any], createdAt: "2027-01-01T00:00:00.000Z" };
    const listed = async () => (await Promise.all([dm, player, undefined].map((did) => store.listCampaigns(did ? { did } : undefined)))).map((l) => l.some((c) => c.id === id));
    await store.putCampaign(id, campaign);
    expect([await store.getDeletedCampaign(id), await store.listDeletedCampaigns(dm)]).toEqual([null, []]);
    await store.markCampaignDeleted(id, "2027-01-02T00:00:00.000Z");
    await store.markCampaignDeleted(id, "2027-01-03T00:00:00.000Z");
    await store.putCampaign(id, { ...campaign, title: "Gone, but saved" });
    expect(await store.getCampaign(id)).toBeNull();
    expect(await listed()).toEqual([false, false, false]);
    const gone = { id, campaign: { ...campaign, title: "Gone, but saved" }, deletedAt: "2027-01-02T00:00:00.000Z", questionsGone: false };
    expect(await store.getDeletedCampaign(id)).toEqual(gone);
    expect([await store.listDeletedCampaigns(dm), await store.listDeletedCampaigns(player), await store.listDeletedCampaigns("did:example:other")]).toEqual([[gone], [gone], []]);
    await store.markQuestionsGone(id);
    expect((await store.getDeletedCampaign(id))?.questionsGone).toBe(true);
    await store.unmarkCampaignDeleted(id);
    expect((await store.getCampaign(id))?.title).toBe("Gone, but saved");
    expect(await listed()).toEqual([true, true, true]);
    expect(await store.getDeletedCampaign(id)).toBeNull();
  });

  it("isolates seats per campaign", async () => {
    const charId = "char.alice";
    const now = new Date().toISOString();

    await store.putCharacter(charId, {
      displayName: "Alice",
      drives: ["Seek the grail"],
      createdAt: now,
    });

    await store.putSeat("camp.1", charId, {
      campaign: "at://camp.1" as any,
      character: `at://${charId}` as any,
      traits: [{ name: "AC", value: "25", confidence: 100 }],
      sourceReplies: [],
      startingLevel: 1,
      startingItems: [],
      advancements: [],
      createdAt: now,
    });

    await store.putSeat("camp.2", charId, {
      campaign: "at://camp.2" as any,
      character: `at://${charId}` as any,
      traits: [{ name: "AC", value: "14", confidence: 100 }],
      sourceReplies: [],
      startingLevel: 1,
      startingItems: [],
      advancements: [],
      createdAt: now,
    });

    const seat1 = await store.getSeat("camp.1", charId);
    const seat2 = await store.getSeat("camp.2", charId);
    expect(seat1?.traits[0]?.value).toBe("25");
    expect(seat2?.traits[0]?.value).toBe("14");
  });

  it("stores sheet versions insert-only, oldest first", async () => {
    const charId = "char.carys";
    const sheet = (createdAt: string, quirk: string) => ({
      character: `at://${charId}` as const,
      class: "rogue" as const,
      abilities: { strength: 8, dexterity: 15, constitution: 13, intelligence: 12, wisdom: 10, charisma: 14 },
      features: ["Sneak Attack"],
      advancements: [],
      traits: [],
      quirks: [quirk],
      equipment: [],
      createdAt,
    });
    const v1 = { ref: { uri: `at://did:plc:carys/app.bardcast.character.sheet/3aaa`, cid: "bafyv1" }, sheet: sheet("2026-10-01T00:00:00.000Z", "Counts the exits") };
    const v2 = {
      ref: { uri: `at://did:plc:carys/app.bardcast.character.sheet/3bbb`, cid: "bafyv2" },
      sheet: { ...sheet("2026-10-02T00:00:00.000Z", "Hums when nervous"), prev: v1.ref },
    };
    await store.putSheetVersion(charId, v2.ref, v2.sheet);
    await store.putSheetVersion(charId, v1.ref, v1.sheet);

    expect(await store.getSheetVersion(v1.ref.uri)).toEqual(v1);
    expect(await store.listSheetVersions(charId)).toEqual([v1, v2]);
    await expect(store.putSheetVersion(charId, v1.ref, v2.sheet)).rejects.toThrow();
    expect(await store.getSheetVersion(v1.ref.uri)).toEqual(v1);
    expect(await store.getSeat("camp.1", charId)).toBeNull();
  });

  it("keeps the action log append-only and in order, and lists a campaign's seats", async () => {
    const action = (label: string, createdAt: string) => ({
      campaign: "at://camp.log",
      chapter: "at://camp.log/chapter/1",
      beat: 0,
      actor: "Fate",
      kind: "damage" as const,
      label,
      effects: [],
      createdAt,
    });
    await store.putAction("camp.log", "at://camp.log/a/3bbb", action("second", "2026-10-02T00:00:00.000Z"));
    await store.putAction("camp.log", "at://camp.log/a/3aaa", action("first", "2026-10-01T00:00:00.000Z"));
    await store.putAction("camp.log", "at://camp.log/a/3ccc", action("third", "2026-10-02T00:00:00.000Z"));
    expect((await store.listActions("camp.log")).map((a) => a.action.label)).toEqual(["first", "second", "third"]);
    await expect(store.putAction("camp.log", "at://camp.log/a/3aaa", action("rewrite", "2026-10-01T00:00:00.000Z"))).rejects.toThrow();
    expect(await store.listActions("camp.other")).toEqual([]);

    const seats = await store.listSeats("camp.1");
    expect(seats.map((s) => s.characterId)).toContain("char.alice");
    expect(seats.every((s) => s.seat.campaign === "at://camp.1")).toBe(true);
  });

  it("persists behavior models and voice profiles", async () => {
    const charId = "char.bob";
    const now = new Date().toISOString();

    await store.putBehavior(charId, {
      modelRef: "fine-tune-123",
      exemplars: ["Never retreat", "Always split the loot"],
      sourceReplies: [],
      updatedAt: now,
    });

    const behavior = await store.getBehavior(charId);
    expect(behavior?.modelRef).toBe("fine-tune-123");
    expect(behavior?.exemplars).toContain("Never retreat");

    await store.putVoice(charId, {
      consent: true,
      status: "pvc",
      modelRef: "elevenlabs-voice-id-456",
      createdAt: now,
    });

    const voice = await store.getVoice(charId);
    expect(voice?.status).toBe("pvc");
    expect(voice?.modelRef).toBe("elevenlabs-voice-id-456");
  });

  it("keeps a campaign's places in order, and updates them in place", async () => {
    const place = (index: number, name: string) => ({
      campaign: "at://campaign.places" as const,
      index,
      template: "tavern" as const,
      name,
      moments: [],
      createdAt: "2026-12-22T00:00:00.000Z",
    });
    await store.putPlace("campaign.places", place(1, "Camp"));
    await store.putPlace("campaign.places", place(0, "The Lantern"));
    await store.putPlace("campaign.places", place(0, "The Salty Goat"));

    expect((await store.listPlaces("campaign.places")).map((p) => p.name)).toEqual(["The Salty Goat", "Camp"]);
    expect(await store.listPlaces("campaign.elsewhere")).toEqual([]);
  });

  it("keeps a player's creations, newest first, and updates them in place", async () => {
    const creation = (createdAt: string, player = "did:plc:wren") => ({
      player,
      status: "talking" as const,
      turns: [],
      settled: {},
      name: {},
      createdAt,
      updatedAt: createdAt,
    });
    await store.putCreation("creation.a", creation("2026-10-28T00:00:00.000Z"));
    await store.putCreation("creation.b", creation("2026-10-28T01:00:00.000Z"));
    await store.putCreation("creation.c", creation("2026-10-28T02:00:00.000Z", "did:plc:other"));
    await store.putCreation("creation.a", { ...creation("2026-10-28T00:00:00.000Z"), status: "ready" });

    expect((await store.getCreation("creation.a"))?.status).toBe("ready");
    expect(await store.getCreation("creation.missing")).toBeNull();
    expect((await store.listCreations("did:plc:wren")).map((c) => c.id)).toEqual(["creation.b", "creation.a"]);

    await store.deleteCreation("creation.b");
    expect((await store.listCreations("did:plc:wren")).map((c) => c.id)).toEqual(["creation.a"]);
  });

  it("persists chapters and prompts", async () => {
    const campaignId = "camp.chapters";
    const now = new Date().toISOString();

    await store.putChapter("ch.1", {
      campaign: `at://${campaignId}` as any,
      index: 1,
      title: "First Steps",
      script: [{ speaker: "narrator", text: "The tavern is quiet." }],
      status: "ready",
      rollLog: [],
      beats: [],
      createdAt: now,
    });

    await store.putChapter("ch.2", {
      campaign: `at://${campaignId}` as any,
      index: 2,
      title: "Into the Mire",
      script: [{ speaker: "gawain", text: "We press on." }],
      status: "writing",
      rollLog: [],
      beats: [],
      createdAt: now,
    });

    const chapters = await store.listChapters(campaignId);
    expect(chapters).toHaveLength(2);
    expect(chapters[0]?.title).toBe("First Steps");
    expect(chapters[1]?.title).toBe("Into the Mire");

    await store.putPrompt("prompt.1", {
      campaign: `at://${campaignId}` as any,
      title: "Where did your scar come from?",
      audience: [],
      intent: "sheet",
      createdAt: now,
    });

    const prompt = await store.getPrompt("prompt.1");
    expect(prompt?.title).toBe("Where did your scar come from?");

    const prompts = await store.listPrompts(campaignId);
    expect(prompts).toHaveLength(1);
    expect(prompts[0]?.title).toBe("Where did your scar come from?");
  });

  it("lists the answers in players' accounts by question, and secrets apart, oldest first", async () => {
    const answer = (n: number) => ({ uri: `at:space/x/${n}`, cid: "c", player: "did:plc:a", createdAt: `2026-12-24T00:00:0${n}Z` });
    await store.putKeptAnswer("camp.k", "at://p/1", answer(2));
    await store.putKeptAnswer("camp.k", "at://p/1", answer(1));
    await store.putKeptAnswer("camp.k", undefined, answer(3));
    expect(await store.findKeptAnswer(answer(1).uri)).toEqual({ campaignId: "camp.k", promptUri: "at://p/1" });
    expect(await store.findKeptAnswer(answer(3).uri)).toEqual({ campaignId: "camp.k" });
    expect(await store.findKeptAnswer("at://nobody/x")).toBeNull();
    expect(await store.listKeptAnswers("camp.k", "at://p/1")).toEqual([answer(1), answer(2)]);
    expect(await store.listKeptAnswers("camp.k")).toEqual([answer(3)]);
    expect(await store.listKeptBy("camp.k", "did:plc:a")).toEqual([answer(1), answer(2), answer(3)]);
    expect(await store.listKeptBy("camp.k", "did:plc:b")).toEqual([]);
    await store.deleteKeptAnswer(answer(1).uri);
    expect(await store.getPrivateSpace("camp.k", "did:plc:a")).toBeNull();
    // The first one made is kept, for whoever asked at the same time.
    for (const space of ["at:space/one", "at:space/two"]) expect(await store.claimPrivateSpace("camp.k", "did:plc:a", space)).toBe("at:space/one");
    expect(await store.getPrivateSpace("camp.k", "did:plc:a")).toBe("at:space/one");
    expect(await store.getPrivateSpace("camp.k", "did:plc:b")).toBeNull();
    await store.claimPrivateSpace("camp.k", "did:plc:b", "at:space/b");
    await store.claimPrivateSpace("camp.other", "did:plc:a", "at:space/other");
    expect(await store.listPrivateSpaces("camp.k")).toEqual([{ did: "did:plc:a", space: "at:space/one" }, { did: "did:plc:b", space: "at:space/b" }]);
    expect(await store.findPrivateSpace("at:space/other")).toEqual({ campaignId: "camp.other", did: "did:plc:a" });
    expect(await store.findPrivateSpace("at:space/two")).toBeNull();
    // At Antiphony: one key each in a campaign, and one for making characters.
    for (const key of ["k1", "k2"]) expect(await store.claimSpaceKey({ did: "did:plc:a", campaignId: "camp.k" }, key)).toBe("k1");
    expect(await store.claimSpaceKey({ did: "did:plc:a" }, "k3")).toBe("k3");
    expect(await store.claimSpaceKey({ did: "did:plc:a" }, "k4")).toBe("k3");
    expect(await store.findSpaceKey("k1")).toEqual({ did: "did:plc:a", campaignId: "camp.k" });
    expect(await store.findSpaceKey("k3")).toEqual({ did: "did:plc:a" });
    expect(await store.findSpaceKey("k2")).toBeNull();
    expect(await store.listKeptAnswers("camp.k", "at://p/1")).toEqual([answer(2)]);
  });

  it("remembers what's still to be deleted, longest waiting first", async () => {
    const recording = (n: number) => ({ uri: `at:space/f/${n}`, onlyCopy: n === 1 });
    for (const n of [1, 2, 3]) await store.putToForget(recording(n), `2026-12-25T00:00:0${n}Z`);
    await store.putToForget(recording(1), "2026-12-25T00:00:09Z");
    expect(await store.listToForget(2)).toEqual([recording(2), recording(3)]);
    await store.deleteToForget(recording(2).uri);
    expect(await store.listToForget(9)).toEqual([recording(3), recording(1)]);
  });

  it("remembers whose access has still to be passed on, once each, longest waiting first", async () => {
    for (const n of [1, 2, 3]) await store.putAccessChange(`camp.${n}`, `2026-12-30T00:00:0${n}Z`);
    await store.putAccessChange("camp.1", "2026-12-30T00:00:09Z");
    expect(await store.listAccessChanges(2)).toEqual(["camp.2", "camp.3"]);
    await store.deleteAccessChange("camp.2");
    expect(await store.listAccessChanges(9)).toEqual(["camp.3", "camp.1"]);
  });

  it("lists what's said under a campaign's posts, oldest first, and forgets one", async () => {
    const note = (n: number) => ({ uri: `at:space/t/${n}`, player: "did:plc:a", under: "table", kept: n === 1, createdAt: `2026-12-25T00:00:0${n}.000Z`, ...(n === 2 ? { to: "at:space/t/1" } : {}) });
    await store.putTalk("camp.t", note(2));
    await store.putTalk("camp.t", note(1));
    await store.putTalk("camp.u", note(3));
    expect(await store.listTalk("camp.t")).toEqual([note(1), note(2)]);
    // Saying it again changes what's kept about it, and not when it was said.
    await store.putTalk("camp.t", { ...note(2), settled: "2026-12-25T01:00:00.000Z" });
    expect(await store.listTalk("camp.t")).toEqual([note(1), { ...note(2), settled: "2026-12-25T01:00:00.000Z" }]);
    await store.deleteTalk(note(1).uri);
    expect(await store.listTalk("camp.t")).toMatchObject([note(2)]);
  });

  it("keeps who may host", async () => {
    const host = { did: "did:plc:b", handle: "b.example", addedAt: "2026-12-23T10:00:00Z" };
    await store.putHost(host);
    await store.putHost({ ...host, did: "did:plc:a", addedAt: "2026-12-22T10:00:00Z" });
    await store.putHost({ ...host, handle: "new.example" });
    expect((await store.listHosts()).map((h) => [h.did, h.handle])).toEqual([["did:plc:a", "b.example"], ["did:plc:b", "new.example"]]);
    await store.deleteHost("did:plc:a");
    expect([await store.isHost("did:plc:a"), await store.isHost("did:plc:b")]).toEqual([false, true]);
  });

  it("keeps the handle from the latest sign-in", async () => {
    expect(await store.keepHandle("did:plc:a", "a.example", "2026-12-02T00:00:00.000Z")).toBe("a.example");
    expect(await store.keepHandle("did:plc:a", "old.example", "2026-12-01T00:00:00.000Z")).toBe("a.example");
    expect(await store.keepHandle("did:plc:a", "new.example", "2026-12-03T00:00:00.000Z")).toBe("new.example");
    expect(await store.getHandles(["did:plc:a", "did:plc:nobody"])).toEqual(new Map([["did:plc:a", "new.example"]]));
  });
});

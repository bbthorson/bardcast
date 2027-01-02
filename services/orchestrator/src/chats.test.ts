import { PGlite } from "@electric-sql/pglite";
import type { Campaign } from "@bardcast/domain";
import { beforeEach, describe, expect, it } from "vitest";
import { migrateD1 } from "./adapters/d1/d1.js";
import { D1Store } from "./adapters/d1/d1-store.js";
import { sqliteD1 } from "./adapters/d1/sqlite-d1.js";
import { InMemoryStore } from "./adapters/in-memory-store.js";
import { pgliteSqlClient } from "./adapters/postgres/client.js";
import { runMigrations } from "./adapters/postgres/migrate.js";
import { PostgresStore } from "./adapters/postgres/postgres-store.js";
import type { CoreServices, Store } from "./ports/index.js";
import { chatsOf, joinChatOf, leaveChat, makeInvite, openInvite, fireFor, fireIn, sitAtTheFire, startChatFor, startMissingChats } from "./use-cases/index.js";

const [DM, WREN, BRAM] = ["did:plc:dm", "did:plc:wren", "did:plc:bram"] as const;
const NOW = "2027-01-02T12:00:00.000Z";
const campaign = (title: string, ...party: string[]): Campaign => ({ title, dm: DM, party: party.map((did) => `at://${did}` as never), createdAt: "2027-01-01T00:00:00.000Z" });

const stores: Record<string, () => Promise<Store>> = {
  memory: async () => new InMemoryStore(),
  D1: async () => {
    const db = sqliteD1();
    await migrateD1(db);
    return new D1Store(db);
  },
  Postgres: async () => {
    const sql = pgliteSqlClient(new PGlite());
    await runMigrations(sql);
    return new PostgresStore(sql);
  },
};

describe.each(Object.entries(stores))("a chat for every campaign (%s)", (_, open) => {
  let store: Store;
  let svc: CoreServices;
  const people = async (did: string = DM) => (await chatsOf(svc, did)).map((c) => c.members.map((m) => m.did));

  beforeEach(async () => {
    store = await open();
    svc = { store, clock: () => new Date(NOW) } as CoreServices;
  });

  it("gives a campaign from before there were chats one, with the same people and who they came as", async () => {
    await store.putCampaign("campaign.1a2b", campaign("Thornwood", WREN, BRAM));
    await store.putCharacter("char.wren", { displayName: "Wren", drives: [], player: WREN, createdAt: NOW });
    await store.putSeat("campaign.1a2b", "char.wren", { createdAt: NOW } as never);
    await startMissingChats(svc);
    expect(await chatsOf(svc, WREN)).toEqual([
      {
        id: "chat.1a2b",
        name: "Thornwood",
        members: [{ did: DM, admin: true }, { did: BRAM, admin: false }, { did: WREN, admin: false, character: { id: "char.wren", name: "Wren" } }],
        campaigns: [{ id: "campaign.1a2b", title: "Thornwood", dm: DM, players: [WREN, BRAM], role: "member", mayJoin: false }],
        start: "yes",
        // Nobody's said yes, and they've only been here a day.
        fire: { ask: false, there: [] },
      },
    ]);
    expect(await store.listCampaignsWithoutChat(10)).toEqual([]);
    expect(await chatsOf(svc, "did:plc:stranger")).toEqual([]);
  });

  it("doesn't wait for the job if somebody looks first", async () => {
    await store.putCampaign("campaign.1", campaign("Thornwood", WREN));
    expect(await people(WREN)).toEqual([[DM, WREN]]);
  });

  it("makes one chat however often it's started, and never from an old copy of the campaign", async () => {
    const before = campaign("Thornwood", WREN, BRAM);
    await store.putCampaign("campaign.1", before);
    await Promise.all([startChatFor(svc, "campaign.1", before), startChatFor(svc, "campaign.1", before), startMissingChats(svc)]);
    // Bram leaves, and a run that read the campaign before he did only now gets to saving it.
    await store.putCampaign("campaign.1", campaign("Thornwood", WREN));
    await leaveChat(svc, { chatId: "chat.1", by: BRAM, did: BRAM });
    await store.startChat({ id: "chat.1", name: "Thornwood", startedBy: DM, createdAt: NOW, members: [DM, WREN, BRAM].map((did) => ({ did, admin: did === DM, joinedAt: NOW })) }, "campaign.1");
    expect(await people()).toEqual([[DM, WREN]]);
  });

  it("keeps up with who joins, who they choose to be, and who leaves", async () => {
    const thornwood = campaign("Thornwood");
    await store.putCampaign("campaign.1", thornwood);
    const join = (did: string, character?: string) => joinChatOf(svc, { campaignId: "campaign.1", campaign: thornwood, did, ...(character ? { character } : {}) });
    await Promise.all([join(WREN), join(BRAM)]);
    await join(WREN, "char.wren");
    await join(WREN);
    // Playing in your own campaign doesn't take the chat from you.
    await join(DM, "char.dana");
    const [chat] = await store.listChats(DM);
    expect(chat!.members.map(({ did, admin, character }) => [did, admin, character])).toEqual([[DM, true, "char.dana"], [BRAM, false, undefined], [WREN, false, "char.wren"]]);
    // Coming to another campaign as somebody else doesn't change who they are in the chat.
    await join(WREN, "char.ash");
    expect((await store.getChat("chat.1"))!.members.find((m) => m.did === WREN)!.character).toBe("char.wren");
    await leaveChat(svc, { chatId: "chat.1", by: WREN, did: WREN });
    expect(await people()).toEqual([[DM, BRAM]]);
  });

  it("shows whoever has an invite the characters who've said yes, and nothing else", async () => {
    await store.putCampaign("campaign.1", campaign("Thornwood", WREN, BRAM));
    await startMissingChats(svc);
    await store.renameChat("chat.1", "Friday people");
    await store.keepHandle(DM, "dana.test", NOW);
    for (const did of [DM, WREN, BRAM]) {
      const id = `char.${did.slice(8)}`;
      await store.putCharacter(id, { displayName: did.slice(8), drives: [], player: did, createdAt: NOW });
      await store.addChatMember("chat.1", { did, admin: did === DM, character: id, joinedAt: NOW });
    }
    const code = (await makeInvite(svc, "chat.1", DM))!;
    const sit = (did: string, there: boolean) => sitAtTheFire(svc, { chatId: "chat.1", did, there });
    expect(await fireFor(svc, code)).toEqual({ group: "Friday people", from: "dana.test", friends: [] });
    await sit(WREN, true);
    await sit(BRAM, false);
    // Looking as they do in their campaign.
    expect((await fireFor(svc, code.toLowerCase()))!.friends).toEqual([{ name: "wren", place: 0 }]);
    await sit(BRAM, true);
    await sit(DM, true);
    // Whoever sent it is first.
    const names = async () => (await fireFor(svc, code))?.friends.map((f) => f.name);
    expect(await names()).toEqual(["dm", "bram", "wren"]);
    expect((await chatsOf(svc, WREN))[0]!.fire).toEqual({ mine: true, ask: false, there: ["wren", "dm", "bram"] });
    await expect(sit("did:plc:stranger", true)).rejects.toThrow();

    await sit(BRAM, false);
    expect(await names()).toEqual(["dm", "wren"]);
    await leaveChat(svc, { chatId: "chat.1", by: WREN, did: WREN });
    expect(await names()).toEqual(["dm"]);
    // Back again, they haven't said.
    await store.addChatMember("chat.1", { did: WREN, admin: false, character: "char.wren", joinedAt: NOW });
    expect(await names()).toEqual(["dm"]);

    // Asked after a few days, until they say.
    svc.clock = () => new Date("2027-01-06T12:00:00.000Z");
    const ask = async (did: string) => (await fireIn(svc, (await store.getChat("chat.1"))!, did)).ask;
    expect([await ask(WREN), await ask(BRAM), await ask(DM)]).toEqual([true, false, false]);
    svc.clock = () => new Date("2027-02-01T12:00:00.000Z");
    expect(await fireFor(svc, code)).toBeNull();
    svc.clock = () => new Date(NOW);
    await store.deleteInvites("chat.1");
    expect(await fireFor(svc, code)).toBeNull();
  });

  it("stays when its campaign goes, until there's nobody in it either", async () => {
    await store.putCampaign("campaign.1", campaign("Thornwood", WREN));
    await startMissingChats(svc);
    await store.markCampaignDeleted("campaign.1", NOW);
    expect((await chatsOf(svc, WREN)).map((c) => [c.name, c.campaigns])).toEqual([["Thornwood", []]]);
    await store.forgetCampaign("campaign.1");
    expect(await store.getChatOf("campaign.1")).toBeNull();
    expect(await people(WREN)).toEqual([[DM, WREN]]);

    await store.putCampaign("campaign.2", { ...campaign("Salt & Iron"), endedAt: NOW });
    await startMissingChats(svc);
    await leaveChat(svc, { chatId: "chat.2", by: DM, did: DM });
    expect(await store.getChat("chat.2")).toMatchObject({ members: [], campaigns: ["campaign.2"] });
    await store.forgetCampaign("campaign.2");
    expect(await store.getChat("chat.2")).toBeNull();
  });

  it("holds several campaigns, and can be renamed, run by others, and deleted", async () => {
    for (const id of ["campaign.1", "campaign.2"]) {
      await store.putCampaign(id, campaign(id));
      await store.startChat({ id: "chat.1", name: "Friends", startedBy: DM, createdAt: NOW, members: [DM, WREN].map((did) => ({ did, admin: did === DM, joinedAt: NOW })) }, id);
    }
    await store.forgetCampaign("campaign.1");
    await store.renameChat("chat.1", "Old friends");
    await store.setChatAdmin("chat.1", WREN, true);
    await store.setChatAdmin("chat.1", DM, false);
    const chat = { id: "chat.1", name: "Old friends", startedBy: DM, createdAt: NOW, members: [{ did: WREN, admin: true, joinedAt: NOW }, { did: DM, admin: false, joinedAt: NOW }], campaigns: ["campaign.2"] };
    expect([await store.getChat("chat.1"), await store.listChats(DM)]).toEqual([chat, [chat]]);
    // What somebody said at the fire, and what it answered, go with it.
    const line = { uri: "at:line", at: NOW };
    await store.setAtFire("chat.1", DM, true);
    await store.setFireLine("chat.1", DM, line);
    await store.setFireLine("chat.1", "did:plc:stranger", line);
    expect((await store.getChat("chat.1"))!.members.map((m) => m.fireLine)).toEqual([undefined, line]);
    await store.claimWhisper("chat.1", "fire", { promptUri: "at:prompt", promptCid: "c", createdAt: NOW });
    await store.createInvite({ code: "C", chatId: "chat.1", createdBy: WREN, createdAt: NOW });
    await store.forgetCampaign("campaign.2");
    await store.deleteChat("chat.1");
    expect([await store.getChat("chat.1"), await store.listChats(DM), await store.getInvite("C"), await store.getWhisper("chat.1", "fire")]).toEqual([null, [], null, null]);
  });

  describe("invites", () => {
    const invite = (did: string) => makeInvite(svc, "chat.1", did);
    /** Which campaign it joins; "chat" if it's only that, and null if it doesn't work. */
    const opens = async (code: string, did: string = BRAM) => {
      const opened = await openInvite(svc, code, did);
      return opened && (opened.joins?.campaignId ?? "chat");
    };

    beforeEach(async () => {
      await store.putCampaign("campaign.1", campaign("Thornwood", WREN));
      await store.putCampaign("campaign.2", campaign("Salt & Iron"));
      await startMissingChats(svc);
    });

    it("are to the chat, and only its admins make them", async () => {
      const code = (await invite(DM))!;
      expect(code).toMatch(/^[0-9A-F]{16}$/);
      expect(await store.getInvite(code)).toEqual({ code, chatId: "chat.1", createdBy: DM, createdAt: NOW });
      expect([await invite(WREN), await invite(BRAM)]).toEqual([null, null]);
      expect([await opens(` ${code.toLowerCase()} `), await opens("NOSUCH")]).toEqual(["campaign.1", null]);
    });

    it("run out after 14 days", async () => {
      const code = (await invite(DM))!;
      svc.clock = () => new Date("2027-01-16T12:00:00.000Z");
      expect(await opens(code)).toBe("campaign.1");
      svc.clock = () => new Date("2027-01-16T12:00:00.001Z");
      expect(await opens(code)).toBeNull();
    });

    it("join the campaign that's running there, if there's just one they may", async () => {
      const code = (await invite(DM))!;
      const now = async (change: Partial<Campaign>) => store.putCampaign("campaign.1", { ...campaign("Thornwood", WREN), ...change });
      await now({ endedAt: NOW });
      expect(await opens(code)).toBe("chat");
      await now({ removed: [BRAM] });
      expect([await opens(code), await opens(code, "did:plc:new")]).toEqual(["chat", "campaign.1"]);
      await now({});
      await store.markCampaignDeleted("campaign.1", NOW);
      expect(await opens(code)).toBe("chat");
      await store.unmarkCampaignDeleted("campaign.1");
      await store.putCampaign("campaign.3", campaign("Another"));
      await store.startChat({ ...(await store.getChat("chat.1"))!, members: [] }, "campaign.3");
      expect(await opens(code)).toBe("chat");
    });

    it("are all cancelled together, and no other chat's with them", async () => {
      const codes = [(await invite(DM))!, (await invite(DM))!, (await makeInvite(svc, "chat.2", DM))!];
      await store.deleteInvites("chat.1");
      expect(await Promise.all(codes.map((c) => opens(c)))).toEqual([null, null, "campaign.2"]);
    });
  });
});

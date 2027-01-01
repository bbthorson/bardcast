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
import { cancelInvites, chatsOf, joinChatOf, leaveChatOf, makeInvite, openInvite, startChatFor, startMissingChats } from "./use-cases/index.js";

const [DM, WREN, BRAM] = ["did:plc:dm", "did:plc:wren", "did:plc:bram"] as const;
const NOW = "2027-01-02T12:00:00.000Z";
const campaign = (title: string, ...party: string[]): Campaign => ({ title, dm: DM, party: party.map((did) => `at://${did}` as never), createdAt: "2027-01-01T00:00:00.000Z" });

/** A store, and how to put an invite from before chats in it. The one in memory never outlives a release, so it has none. */
interface Opened {
  store: Store;
  oldInvite?: (code: string, campaignId: string, createdAt: string) => Promise<unknown>;
}
const OLD = "INSERT INTO campaign_invites (code, campaign_id, created_by, created_at) VALUES";

const stores: Record<string, () => Promise<Opened>> = {
  memory: async () => ({ store: new InMemoryStore() }),
  D1: async () => {
    const db = sqliteD1();
    await migrateD1(db);
    return { store: new D1Store(db), oldInvite: (...invite) => db.prepare(`${OLD} (?1, ?2, 'did:plc:dm', ?3)`).bind(...invite).run() };
  },
  Postgres: async () => {
    const sql = pgliteSqlClient(new PGlite());
    await runMigrations(sql);
    return { store: new PostgresStore(sql), oldInvite: (...invite) => sql.query(`${OLD} ($1, $2, 'did:plc:dm', $3)`, invite) };
  },
};

describe.each(Object.entries(stores))("a chat for every campaign (%s)", (_, open) => {
  let store: Store;
  let oldInvite: Opened["oldInvite"];
  let svc: CoreServices;
  const people = async (did: string = DM) => (await chatsOf(svc, did)).map((c) => c.members.map((m) => m.did));

  beforeEach(async () => {
    ({ store, oldInvite } = await open());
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
        members: [{ did: DM, admin: true }, { did: BRAM, admin: false }, { did: WREN, admin: false, character: "char.wren" }],
        campaigns: [{ id: "campaign.1a2b", title: "Thornwood", dm: DM }],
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
    await leaveChatOf(svc, { campaignId: "campaign.1", campaign: before, did: BRAM });
    await store.putCampaign("campaign.1", campaign("Thornwood", WREN));
    await store.startChat({ id: "chat.1", name: "Thornwood", createdAt: NOW, members: [DM, WREN, BRAM].map((did) => ({ did, admin: did === DM, joinedAt: NOW })) }, "campaign.1");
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
    await leaveChatOf(svc, { campaignId: "campaign.1", campaign: thornwood, did: WREN });
    expect(await people()).toEqual([[DM, BRAM]]);
  });

  it("goes with its campaign: hidden while that's deleted, back with it, and gone for good with it", async () => {
    await store.putCampaign("campaign.1", campaign("Thornwood", WREN));
    await store.putCampaign("campaign.2", campaign("Salt & Iron", WREN));
    await store.markCampaignDeleted("campaign.1", NOW);
    await startMissingChats(svc);
    const names = async () => (await chatsOf(svc, WREN)).map((c) => c.name);
    expect(await names()).toEqual(["Salt & Iron"]);
    await store.unmarkCampaignDeleted("campaign.1");
    expect((await names()).sort()).toEqual(["Salt & Iron", "Thornwood"]);
    await store.forgetCampaign("campaign.1");
    expect((await store.listChats(WREN)).map((c) => c.id)).toEqual(["chat.2"]);
    expect(await store.getChatOf("campaign.1")).toBeNull();
  });

  it("outlives one of its campaigns if there's another in it", async () => {
    for (const id of ["campaign.1", "campaign.2"]) {
      await store.putCampaign(id, campaign(id));
      await store.startChat({ id: "chat.1", name: "Friends", createdAt: NOW, members: [{ did: DM, admin: true, joinedAt: NOW }] }, id);
    }
    await store.forgetCampaign("campaign.1");
    expect(await store.listChats(DM)).toEqual([{ id: "chat.1", name: "Friends", createdAt: NOW, members: [{ did: DM, admin: true, joinedAt: NOW }], campaigns: ["campaign.2"] }]);
  });

  describe("invites", () => {
    const thornwood = campaign("Thornwood", WREN);
    const invite = (did: string) => makeInvite(svc, { campaignId: "campaign.1", campaign: thornwood, did });
    const opens = async (code: string) => (await openInvite(svc, code))?.campaignId ?? null;

    beforeEach(async () => {
      await store.putCampaign("campaign.1", thornwood);
      await store.putCampaign("campaign.2", campaign("Salt & Iron"));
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

    it("stop while the campaign's deleted, and go with the chat", async () => {
      const code = (await invite(DM))!;
      await store.markCampaignDeleted("campaign.1", NOW);
      expect(await opens(code)).toBeNull();
      await store.unmarkCampaignDeleted("campaign.1");
      expect(await opens(code)).toBe("campaign.1");
      await store.forgetCampaign("campaign.1");
      expect(await store.getInvite(code)).toBeNull();
    });

    it("still work if they were sent before there were chats, and are cancelled with the rest", async () => {
      if (!oldInvite) return;
      await oldInvite("OLD1", "campaign.1", "2027-01-01T00:00:00.000Z");
      await oldInvite("OLD2", "campaign.2", "2027-01-01T00:00:00.000Z");
      await oldInvite("EXPIRED", "campaign.1", "2026-12-01T00:00:00.000Z");
      // Even before the campaign has its chat.
      expect([await opens("old1"), await opens("EXPIRED")]).toEqual(["campaign.1", null]);
      const code = (await invite(DM))!;
      await cancelInvites(svc, "campaign.1", thornwood);
      expect([await opens("OLD1"), await opens(code), await opens("OLD2")]).toEqual([null, null, "campaign.2"]);
    });
  });
});

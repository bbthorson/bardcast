import { cidForLex } from "@atproto/lex-cbor";
import { CharacterSheet, Collections, levelUp } from "@bardcast/domain";
import { describe, expect, it } from "vitest";
import { InMemoryStore } from "../adapters/in-memory-store.js";
import { StubIdentityProvider } from "../adapters/stub-identity-provider.js";
import { createApp } from "../app.js";
import { PlayerRepoError, type CoreServices, type PlayerRepo } from "../ports/index.js";
import { accountCopyOf, agreeToPublish, publishAfterSignIn, publishCharacter, publishDueCharacters } from "./publish-character.js";
import { currentSheet, writeSheetVersion } from "./sheets.js";

const ALICE = "did:plc:alice";
const CHAR = "char.3kgawain";
const T = "2026-10-01T00:00:00.000Z";
const PROFILE = `at://${ALICE}/${Collections.characterProfile}/3kgawain`;

/** An account that keeps records like a PDS: by URI, answering with the record's real CID. */
class FakeRepo implements PlayerRepo {
  records = new Map<string, Record<string, unknown>>();
  writes: string[] = [];
  fail: PlayerRepoError | null = null;
  /** How many writes go through before `fail`. */
  allow = 0;
  async putRecord({ did, collection, rkey, record }: Parameters<PlayerRepo["putRecord"]>[0]) {
    if (this.fail && this.allow-- <= 0) throw this.fail;
    const uri = `at://${did}/${collection}/${rkey}`;
    this.records.set(uri, record);
    this.writes.push(uri);
    return { uri, cid: (await cidForLex(record as never)).toString() };
  }
}

async function setup() {
  const repo = new FakeRepo();
  const time = { now: Date.parse("2026-12-23T10:00:00.000Z") };
  const svc = {
    store: new InMemoryStore(),
    identity: new StubIdentityProvider(),
    playerRepo: repo,
    clock: () => new Date(time.now),
  } as unknown as CoreServices;
  await svc.store.putCharacter(CHAR, { player: ALICE, displayName: "Gawain", drives: ["honour"], createdAt: T });
  const sheet = CharacterSheet.parse({
    character: PROFILE,
    class: "fighter",
    abilities: { strength: 15, dexterity: 12, constitution: 14, intelligence: 8, wisdom: 13, charisma: 10 },
    createdAt: T,
  });
  const ref = await writeSheetVersion(svc, CHAR, sheet);
  await svc.store.putCreation("creation.1", { player: ALICE, status: "confirmed", turns: [], settled: {}, name: {}, character: CHAR, createdAt: T, updatedAt: T });
  const gainLevel = async () => {
    const { ref: at, sheet: now } = (await currentSheet(svc, CHAR))!;
    return writeSheetVersion(svc, CHAR, levelUp(now, at, { level: 1 + now.advancements.length + 1, hitPoints: 6, features: [], createdAt: T }, T));
  };
  return { svc, repo, time, ref, gainLevel };
}

const down = () => new PlayerRepoError("upstream", "the PDS answered 502");
const signedOut = () => new PlayerRepoError("unauthorized", "no session to write with");

describe("putting a character in its player's account", () => {
  it("sends nothing until they've agreed, on any path", async () => {
    const { svc, repo } = await setup();
    await publishCharacter(svc, CHAR);
    await publishDueCharacters(svc);
    await publishAfterSignIn(svc, [CHAR]);
    expect(repo.writes).toEqual([]);
    expect(await accountCopyOf(svc, CHAR)).toBe("ask");
  });

  it("sends the sheet, then the profile that points at it, at the URIs and CIDs seats already hold", async () => {
    const { svc, repo, ref } = await setup();
    await agreeToPublish(svc, { characterId: CHAR, did: ALICE });
    await publishCharacter(svc, CHAR);
    expect(repo.writes).toEqual([ref.uri, PROFILE]);
    expect((await cidForLex(repo.records.get(ref.uri) as never)).toString()).toBe(ref.cid);
    expect(repo.records.get(PROFILE)).toMatchObject({ $type: Collections.characterProfile, displayName: "Gawain", sheet: ref });
    expect(await accountCopyOf(svc, CHAR)).toBe("saved");
    expect(await svc.store.listFailures()).toEqual([]);
  });

  it("follows with a new version by itself, and never sends an old one again", async () => {
    const { svc, repo, ref, gainLevel } = await setup();
    await agreeToPublish(svc, { characterId: CHAR, did: ALICE });
    await publishCharacter(svc, CHAR);
    repo.records.delete(ref.uri); // The player deleted it. It's theirs to delete.
    repo.writes = [];

    const next = await gainLevel();
    expect(await accountCopyOf(svc, CHAR)).toBe("saving");
    await publishDueCharacters(svc);
    expect(repo.writes).toEqual([next.uri, PROFILE]);
    expect(repo.records.get(PROFILE)).toMatchObject({ sheet: next });
    expect(await accountCopyOf(svc, CHAR)).toBe("saved");
  });

  it("notices a version written while it was sending", async () => {
    const { svc, repo, gainLevel } = await setup();
    await agreeToPublish(svc, { characterId: CHAR, did: ALICE });
    const put = repo.putRecord.bind(repo);
    let once = true;
    repo.putRecord = async (input) => {
      if (once) {
        once = false;
        await gainLevel();
      }
      return put(input);
    };
    await publishCharacter(svc, CHAR);
    expect(await accountCopyOf(svc, CHAR)).toBe("saving");
    await publishDueCharacters(svc);
    expect(await accountCopyOf(svc, CHAR)).toBe("saved");
    expect(repo.records.get(PROFILE)).toMatchObject({ sheet: (await currentSheet(svc, CHAR))!.ref });
  });

  it("picks up where it stopped when their provider is down, waiting longer each time", async () => {
    const { svc, repo, time, ref } = await setup();
    await agreeToPublish(svc, { characterId: CHAR, did: ALICE });
    repo.fail = down();
    repo.allow = 1; // The sheet lands, the profile doesn't.
    await publishCharacter(svc, CHAR);
    expect(await accountCopyOf(svc, CHAR)).toBe("saving");
    expect((await svc.store.listFailures()).map((f) => [f.kind, f.refs])).toEqual([["publishing", [CHAR]]]);

    const due = async () => (await svc.store.listDuePublications(svc.clock().toISOString(), 10)).length;
    expect(await due()).toBe(0);
    time.now += 15 * 60_000;
    await publishDueCharacters(svc);
    time.now += 15 * 60_000;
    expect(await due()).toBe(0);
    time.now += 15 * 60_000;
    expect(await due()).toBe(1);

    repo.fail = null;
    await publishDueCharacters(svc);
    expect(repo.writes).toEqual([ref.uri, PROFILE]);
    expect(await accountCopyOf(svc, CHAR)).toBe("saved");
  });

  it("waits for them to sign in again, without telling whoever runs Bardcast", async () => {
    const { svc, repo } = await setup();
    await agreeToPublish(svc, { characterId: CHAR, did: ALICE });
    repo.fail = signedOut();
    await publishCharacter(svc, CHAR);
    expect(await accountCopyOf(svc, CHAR)).toBe("sign_in");
    expect(await svc.store.listFailures()).toEqual([]);

    repo.fail = null;
    await publishAfterSignIn(svc, [CHAR]);
    expect(await accountCopyOf(svc, CHAR)).toBe("saved");
  });

  it("reports a copy whose CID isn't the one seats hold", async () => {
    const { svc, repo } = await setup();
    await agreeToPublish(svc, { characterId: CHAR, did: ALICE });
    repo.putRecord = async ({ did, collection, rkey }) => ({ uri: `at://${did}/${collection}/${rkey}`, cid: "bafyother" });
    await publishCharacter(svc, CHAR);
    expect((await svc.store.listFailures()).map((f) => f.kind)).toEqual(["publishing"]);
  });

  it("only takes a yes from the player, for a character that can be there", async () => {
    const { svc } = await setup();
    expect(await agreeToPublish(svc, { characterId: CHAR, did: "did:plc:bob" })).toBe(false);
    await svc.store.putCharacter("gawain", { player: ALICE, displayName: "Sample", drives: [], createdAt: T });
    expect(await agreeToPublish(svc, { characterId: "gawain", did: ALICE })).toBe(false);
    expect(await accountCopyOf(svc, "gawain")).toBeUndefined();
  });

  it("asks over HTTP, and leaves it out altogether without real sign-in", async () => {
    const { svc, repo } = await setup();
    const app = createApp(svc);
    const as = (did: string, method = "GET") => ({ method, headers: { "X-Acting-Did": did } });
    const mine = async () => ((await (await app.request("/api/characters", as(ALICE))).json()) as { characters: Array<{ account?: string }> }).characters[0]!.account;
    expect(await mine()).toBe("ask");
    expect((await app.request(`/api/characters/${CHAR}/account`, { method: "POST" })).status).toBe(401);
    expect((await app.request(`/api/characters/${CHAR}/account`, as("did:plc:bob", "POST"))).status).toBe(404);
    expect(repo.writes).toEqual([]);
    expect(await (await app.request(`/api/characters/${CHAR}/account`, as(ALICE, "POST"))).json()).toEqual({ account: "saved" });
    expect(await mine()).toBe("saved");

    delete svc.playerRepo;
    expect(await mine()).toBeUndefined();
  });
});

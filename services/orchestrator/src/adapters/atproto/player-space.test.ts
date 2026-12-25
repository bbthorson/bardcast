import { describe, expect, it } from "vitest";
import { AtprotoPlayerSpace } from "./player-space.js";
import { CAMPAIGN_PLAYER_SCOPE, PLAYER_SPACE_SCOPE, PRIVATE_PLAYER_SCOPE } from "./scopes.js";

const ALICE = "did:plc:alice";
const SPACE = `at:space/${ALICE}/app.bardcast.space.player/3kspace`;
const URI = `${SPACE}/${ALICE}/dev.antiphony.audio.post/3k`;
const audio = new Blob(["voice"], { type: "audio/webm;codecs=opus" });

/** A PDS that answers each method with what it's given, and keeps what it was asked. */
function pds(answers: Record<string, unknown | Response>, scope = `atproto ${PLAYER_SPACE_SCOPE}`) {
  const asked: { method: string; query: Record<string, string>; type: string | null; body?: unknown }[] = [];
  const account = new AtprotoPlayerSpace({
    restoreSession: async () => ({
      getTokenInfo: async () => ({ scope }),
      fetchHandler: async (path, init = {}) => {
        const url = new URL(path, "https://pds.test");
        const method = url.pathname.split(".").at(-1)!;
        asked.push({
          method,
          query: Object.fromEntries(url.searchParams),
          type: new Headers(init.headers).get("content-type"),
          ...(typeof init.body === "string" ? { body: JSON.parse(init.body) } : {}),
        });
        const answer = answers[method];
        return answer instanceof Response ? answer : Response.json(answer ?? {});
      },
    }),
  });
  return { account, asked };
}
const refusal = (status: number, error: string) => Response.json({ error, message: "their words" }, { status });

describe("a player's own space", () => {
  it("makes a personal space the first time, and saves the recording in it", async () => {
    const { account, asked } = pds({ listSpaces: { spaces: [] }, createSpace: { space: SPACE }, uploadBlob: { blob: { size: 5 } }, createRecord: { uri: URI, cid: "bafy" } });
    expect(await account.save({ did: ALICE, audio, title: "Who are you?" })).toEqual({ uri: URI, cid: "bafy" });
    expect(asked.map((a) => a.method)).toEqual(["listSpaces", "createSpace", "uploadBlob", "createRecord"]);
    expect(asked[1]!.body).toEqual({ spaceType: "app.bardcast.space.player", policy: { $type: "com.atproto.personalspace.policy" } });
    expect(asked[2]!.type).toBe("audio/webm");
    expect(asked[3]!.body).toMatchObject({ space: SPACE, repo: ALICE, record: { title: "Who are you?", text: "", embed: { audio: { size: 5 } } } });
  });

  it("uses the space they have", async () => {
    const { account, asked } = pds({ listSpaces: { spaces: [{ space: SPACE }] }, uploadBlob: { blob: {} }, createRecord: { uri: URI, cid: "bafy" } });
    await account.save({ did: ALICE, audio, title: "Q" });
    expect(asked.map((a) => a.method)).not.toContain("createSpace");
  });

  it("saves what's between them and the DM only if they've agreed to that too, naming the question", async () => {
    const space = `at:space/did:plc:dm/app.bardcast.space.whisper/campaign.1a2b:${ALICE}`;
    const answers = { uploadBlob: { blob: {} }, createRecord: { uri: `${space}/${ALICE}/dev.antiphony.audio.post/3k`, cid: "bafy" } };
    const question = { uri: `${space}/did:plc:dm/dev.antiphony.audio.post/3j`, cid: "bafyq" };
    const { account, asked } = pds(answers, `atproto ${PRIVATE_PLAYER_SCOPE}`);
    await account.save({ did: ALICE, audio, title: "Q", space, answers: question });
    expect(asked.at(-1)!.body).toMatchObject({ space, record: { reply: { root: question, parent: question } } });

    const before = pds(answers, `atproto ${CAMPAIGN_PLAYER_SCOPE}`);
    expect(await before.account.save({ did: ALICE, audio, title: "Q", space })).toBeNull();
    expect(before.asked).toEqual([]);
  });

  it("saves a question somebody typed, with no sound to upload", async () => {
    const space = "at:space/did:plc:alice/app.bardcast.space.campaign/campaign.1a2b";
    const { account, asked } = pds({ createRecord: { uri: `${space}/${ALICE}/dev.antiphony.audio.post/3k`, cid: "bafy" } }, `atproto ${CAMPAIGN_PLAYER_SCOPE}`);
    await account.save({ did: ALICE, title: "Who goes first?", text: "A bridge.", space });
    expect(asked.map((a) => a.method)).toEqual(["createRecord"]);
    const { record } = asked[0]!.body as { record: object };
    expect(record).toMatchObject({ title: "Who goes first?", text: "A bridge." });
    expect(record).not.toHaveProperty("embed");
  });

  it("saves an answer in the campaign's space, and deletes it there, if they've agreed to that", async () => {
    const space = "at:space/did:plc:dm/app.bardcast.space.campaign/campaign.1a2b";
    const uri = `${space}/${ALICE}/dev.antiphony.audio.post/3k`;
    const answers = { uploadBlob: { blob: {} }, createRecord: { uri, cid: "bafy" } };
    const { account, asked } = pds(answers, `atproto ${CAMPAIGN_PLAYER_SCOPE}`);
    expect(await account.save({ did: ALICE, audio, title: "Q", space })).toEqual({ uri, cid: "bafy" });
    await account.remove({ did: ALICE, uri });
    expect(asked.map((a) => a.method)).toEqual(["uploadBlob", "createRecord", "deleteRecord"]);
    for (const { body } of asked.slice(1)) expect(body).toMatchObject({ space, repo: ALICE });

    const before = pds(answers);
    expect(await before.account.save({ did: ALICE, audio, title: "Q", space })).toBeNull();
    expect(before.asked).toEqual([]);
  });

  it("leaves an account that hasn't agreed alone", async () => {
    const { account, asked } = pds({}, "atproto");
    expect(await account.save({ did: ALICE, audio, title: "Q" })).toBeNull();
    expect(asked).toEqual([]);
    expect(await new AtprotoPlayerSpace({ restoreSession: async () => null }).save({ did: ALICE, audio, title: "Q" })).toBeNull();
  });

  it("deletes a recording, and doesn't mind if it's gone already", async () => {
    const { account, asked } = pds({ deleteRecord: refusal(400, "SpaceNotFound") });
    await account.remove({ did: ALICE, uri: URI });
    expect(asked).toMatchObject([{ method: "deleteRecord", body: { space: SPACE, repo: ALICE, collection: "dev.antiphony.audio.post", rkey: "3k" } }]);
    await expect(account.remove({ did: "did:plc:bob", uri: URI })).rejects.toThrow("not a recording of theirs");
  });

  it("says who can fix it, and never repeats what the PDS said", async () => {
    await expect(pds({ getDelegationToken: refusal(403, "ScopeMissing") }).account.pass({ did: ALICE, space: SPACE })).rejects.toMatchObject({ code: "scope_missing" });
    await expect(pds({ deleteRecord: refusal(500, "Oops") }).account.remove({ did: ALICE, uri: URI })).rejects.toMatchObject({
      code: "upstream",
      message: "com.atproto.space.deleteRecord: the PDS answered 500 Oops",
    });
    await expect(new AtprotoPlayerSpace({ restoreSession: async () => null }).pass({ did: ALICE, space: SPACE })).rejects.toMatchObject({ code: "unauthorized" });
  });
});

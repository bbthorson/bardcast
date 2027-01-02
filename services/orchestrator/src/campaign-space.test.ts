import { campaignSpace, parseSpaceUri, spaceOfRecordUri, spaceRecordUri, spaceUri, SpaceTypes, whisperSpace, type StrongRef } from "@bardcast/domain";
import { PwaEngagementChannel } from "@bardcast/engagement";
import { beforeEach, describe, expect, it } from "vitest";
import { InMemoryStore } from "./adapters/in-memory-store.js";
import { StubAudioRenderer } from "./adapters/stub-audio-renderer.js";
import { StubDecisionModel } from "./adapters/stub-decision-model.js";
import { StubIdentityProvider } from "./adapters/stub-identity-provider.js";
import { StubNarrativeWriter } from "./adapters/stub-narrative-writer.js";
import { StubVoiceCloner } from "./adapters/stub-voice-cloner.js";
import { createApp } from "./app.js";
import type { AntiphonyReply } from "./ports/antiphony-gateway.js";
import type { CoreServices } from "./ports/index.js";
import { PlayerRepoError } from "./ports/player-repo.js";
import { InMemoryAudioStorage } from "./adapters/r2-audio-storage.js";
import { answerHeard, checkSpaceAccess, startMissingChats, writeSheetVersion, deleteForGood, forgetWaiting, recheckSpaces, settleAccess } from "./use-cases/index.js";

const WREN = "did:plc:wren";
const BRAM = "did:plc:bram";
const DM = "did:plc:dm";
const CAMPAIGN = "campaign.vigil";
const SPACE = spaceUri({ authority: DM, type: SpaceTypes.campaign, key: CAMPAIGN });
/** Whose it is can't be read from the address, as in a real account. */
const privately = (did: string) => spaceUri({ authority: DM, type: SpaceTypes.whisper, key: `random-${[WREN, BRAM, DM].indexOf(did)}` });

let store: InMemoryStore;
let svc: CoreServices;
/** Recordings in players' accounts, and Antiphony's copies of them. */
let accounts: Map<string, { did: string; title: string; answers?: StrongRef }>;
/** The DM's questions, in the DM's account. */
let questions: Map<string, { title: string; text?: string }>;
let copies: Set<string>;
/** What Antiphony holds itself. */
let withAntiphony: AntiphonyReply[];
let promptsThere: Array<{ uri: string; by: string }>;
let spacesDeleted: string[];
let askedThere: Array<{ type: string; skey: string }>;
let passes: string[];
/** Who was told to look again, and what was sent to whose phone. */
let changes: string[];
let pushes: Array<{ kind: string; to: string; title: string; body: string; tag: string }>;
/** Whether Antiphony has the words yet. */
let transcribed: boolean;
/** Whose account can't take a recording, and what else goes wrong. */
let cannot: Set<string>;
let broken: { open?: Error | "refused"; private?: Error | "refused"; take?: Error; remove?: Error; forget?: Error };

const as = (did: string, path: string, init: RequestInit = {}) =>
  createApp(svc).request(`/api/campaigns/${CAMPAIGN}${path}`, { ...init, headers: { "X-Acting-Did": did, ...(init.headers as Record<string, string>) } });
const read = async <T>(did: string, path: string) => (await (await as(did, path)).json()) as T;
const send = (did: string, path: string, fields: Record<string, string> = {}) => {
  const body = new FormData();
  body.append("audio", new Blob(["sound"], { type: "audio/webm" }), "a.webm");
  for (const [k, v] of Object.entries(fields)) body.append(k, v);
  return as(did, path, { method: "POST", body });
};
const ask = async (body: object) =>
  ((await (await as(DM, "/prompts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "Q", ...body }) })).json()) as { antiphonyPromptUri: string })
    .antiphonyPromptUri;
const reply = async (did: string, promptUri: string) => {
  const res = await send(did, `/characters/${did}/reply`, { promptUri });
  // What follows from an answer carries on after it's been sent.
  await new Promise((done) => setTimeout(done, 5));
  return res;
};
const heard = async (did: string, promptUri: string) =>
  (await read<{ answers?: Array<{ characterId: string }> }>(did, `/answers?promptUri=${encodeURIComponent(promptUri)}`)).answers?.map((a) => a.characterId).sort();
/** The space at Antiphony that a player has for what only the DM hears. */
const atAntiphony = async (did: string) => whisperSpace(await store.claimSpaceKey({ did, campaignId: CAMPAIGN }, "none made"));
const secrets = async (did: string) => (await read<{ secrets: Array<{ characterId: string }> }>(did, "/secrets")).secrets.map((s) => s.characterId).sort();

beforeEach(async () => {
  store = new InMemoryStore();
  accounts = new Map();
  questions = new Map();
  copies = new Set();
  withAntiphony = [];
  promptsThere = [];
  spacesDeleted = [];
  askedThere = [];
  passes = [];
  changes = [];
  pushes = [];
  transcribed = true;
  cannot = new Set();
  broken = {};
  let n = 0;
  svc = {
    store,
    antiphony: {
      recording: async () => null,
      requestTranscript: async () => {},
      deleteReply: async (uri) => {
        if (broken.forget) throw broken.forget;
        withAntiphony = withAntiphony.filter((r) => r.uri !== uri);
      },
      ensureSpace: async () => {},
      listPrompts: async (did) => promptsThere.filter((p) => p.by === did).map((p) => p.uri),
      deletePrompt: async (uri) => {
        if (broken.forget) throw broken.forget;
        promptsThere = promptsThere.filter((p) => p.uri !== uri);
        withAntiphony = withAntiphony.filter((r) => r.promptUri !== uri);
        return true;
      },
      deleteSpace: async ({ type, skey }) => {
        const isIn = (uri: string) => parseSpaceUri(spaceOfRecordUri(uri)!)!.key === skey;
        if ([...promptsThere, ...withAntiphony].some((p) => isIn(p.uri))) throw new Error("SPACE_NOT_EMPTY");
        spacesDeleted.push(`${type}/${skey}`);
        return true;
      },
      createPrompt: async ({ space, actingDid }) => {
        askedThere.push(space);
        const uri = spaceRecordUri({ authority: "did:web:bardcast.app", type: space.type, key: space.skey, author: DM, collection: "dev.antiphony.audio.post", rkey: `p${++n}` });
        promptsThere.push({ uri, by: actingDid });
        return { uri, cid: `cid-${uri}`, postId: "p", createdAt: "" };
      },
      listReplies: async (promptUri) => {
        // It has never heard of a question that's in somebody's account.
        if (questions.has(promptUri)) throw new Error("POST_NOT_FOUND");
        return withAntiphony.filter((r) => r.promptUri === promptUri);
      },
      playbackUrl: async () => undefined,
      createReply: async ({ promptUri, actingDid, space }) => {
        const uri = spaceRecordUri({ authority: "did:web:bardcast.app", type: space!.type, key: space!.skey, author: actingDid, collection: "dev.antiphony.audio.post", rkey: `r${++n}` });
        withAntiphony.push({ uri, cid: "c", promptUri, author: actingDid, authorDid: actingDid, transcript: "I sold the map.", createdAt: "2026-01-01T00:00:00Z" });
        return uri;
      },
    },
    ownSpace: {
      account: {
        save: async ({ did, title, text, space, audio, answers }) => {
          if (cannot.has(did)) return null;
          const uri = `${space}/${did}/dev.antiphony.audio.post/k${++n}`;
          if (audio) accounts.set(uri, { did, title, ...(answers ? { answers } : {}) });
          else questions.set(uri, { title, ...(text ? { text } : {}) });
          return { uri, cid: "bafy" };
        },
        remove: async ({ uri }) => {
          if (broken.remove) throw broken.remove;
          accounts.delete(uri);
          questions.delete(uri);
        },
        pass: async () => {
          throw new Error("a campaign's space isn't the player's to let anyone into");
        },
      },
      antiphony: {
        take: async ({ uri, pass }) => {
          if (broken.take) throw broken.take;
          passes.push(pass);
          copies.add(uri);
        },
        read: async (uri) => (copies.has(uri) ? { audioUrl: `https://signed/${uri}`, ...(transcribed ? { transcript: "I go over first.", transcription: "ready" } : { transcription: "pending" }) } : null),
        forget: async (uri) => {
          if (broken.forget) throw broken.forget;
          copies.delete(uri);
        },
        copiesIn: async (space) => [...copies].filter((uri) => spaceOfRecordUri(uri) === space).slice(0, 100),
        spaces: async () => [...new Set([...copies].map((uri) => spaceOfRecordUri(uri)!))],
        recheck: async ({ pass }) => {
          passes.push(pass);
          for (const uri of copies) if (!accounts.has(uri)) copies.delete(uri);
        },
      },
    },
    campaignSpaces: {
      open: async ({ dm, campaignId, player }) => {
        const wrong = player ? broken.private : broken.open;
        if (wrong === "refused") return null;
        if (wrong) throw wrong;
        if (player) return privately(player);
        const { type, skey } = campaignSpace(campaignId);
        return spaceUri({ authority: dm, type, key: skey });
      },
      pass: async (space) => `Bardcast's pass to ${space}`,
    },
    narrative: new StubNarrativeWriter(),
    voice: new StubVoiceCloner(),
    audio: new StubAudioRenderer(),
    identity: new StubIdentityProvider(),
    decisions: new StubDecisionModel(),
    live: { inTurn: (_id, work) => work(), changed: async (id) => void changes.push(id) },
    engagement: new PwaEngagementChannel({ apiBaseUrl: "http://test", sendPush: async (push) => void pushes.push(push) }),
    clock: () => new Date(Date.UTC(2026, 0, 5, 0, 0, n)),
  };
  await store.putCampaign(CAMPAIGN, { title: "Vigil", dm: DM, party: [`at://${WREN}`, `at://${BRAM}`], space: SPACE, createdAt: "2026-01-01T00:00:00Z" });
});

describe("the campaign's space in its DM's account", () => {
  const start = async () =>
    (
      (await (
        await createApp(svc).request("/api/campaigns", { method: "POST", headers: { "X-Acting-Did": DM, "content-type": "application/json" }, body: JSON.stringify({ title: "Vigil" }) })
      ).json()) as { id: string; campaign: { space?: string } }
    );

  it("is made when the campaign starts", async () => {
    const { id, campaign } = await start();
    expect(campaign.space).toBe(spaceUri({ authority: DM, type: SpaceTypes.campaign, key: id }));
    expect((await store.getCampaign(id))?.space).toBe(campaign.space);
  });

  it("doesn't hold up a campaign when it can't be made, and is made later once it can", async () => {
    await store.putCampaign(CAMPAIGN, { title: "Vigil", dm: DM, party: [], createdAt: "2026-01-01T00:00:00Z" });
    broken.open = "refused";
    expect((await start()).campaign.space).toBeUndefined();
    await ask({});
    expect(await store.listFailures()).toEqual([]);
    broken.open = new PlayerRepoError("upstream", "down");
    await ask({});
    expect((await store.listFailures()).map((f) => f.kind)).toEqual(["recording"]);
    expect((await store.getCampaign(CAMPAIGN))?.space).toBeUndefined();
    delete broken.open;
    await ask({});
    expect((await store.getCampaign(CAMPAIGN))?.space).toBe(SPACE);
  });
});

describe("what a player says in a campaign", () => {
  it("is saved in their own account, let in on Bardcast's pass, and heard by whoever the DM chose", async () => {
    const open = await ask({ title: "Who goes first?", heardBy: "party" });
    const closed = await ask({ title: "What haven't you said?", heardBy: "dm" });
    for (const uri of [open, closed]) expect((await reply(WREN, uri)).status).toBe(201);
    // Each names the question, and only what the table hears is in the table's space.
    expect([...accounts].map(([uri, kept]) => [spaceOfRecordUri(uri), kept])).toEqual([
      [SPACE, { did: WREN, title: "Who goes first?", answers: { uri: open, cid: "bafy" } }],
      [privately(WREN), { did: WREN, title: "What haven't you said?", answers: { uri: closed, cid: "bafy" } }],
    ]);
    expect(withAntiphony).toEqual([]);
    expect(passes).toEqual([`Bardcast's pass to ${SPACE}`, `Bardcast's pass to ${privately(WREN)}`]);

    expect(await heard(DM, open)).toEqual([WREN]);
    expect(await heard(BRAM, open)).toEqual([WREN]);
    expect(await heard(DM, closed)).toEqual([WREN]);
    expect(await heard(WREN, closed)).toEqual([WREN]);
    expect(await heard(BRAM, closed)).toEqual([]);
    const { prompts } = await read<{ prompts: Array<{ answers?: object }> }>(DM, "/prompts");
    expect(prompts.map((p) => p.answers)).toEqual([
      { answered: [WREN], waiting: [BRAM] },
      { answered: [WREN], waiting: [BRAM] },
    ]);
    // It's what their character is learned from.
    expect((await store.getBehavior(WREN))?.exemplars).toEqual(["I go over first."]);
  });

  it("can't be saved by anyone it wasn't asked of, or anyone outside the party", async () => {
    const wrens = await ask({ audience: [WREN], heardBy: "dm" });
    expect((await reply(BRAM, wrens)).status).toBe(404);
    expect((await reply("did:plc:stranger", wrens)).status).toBe(403);
    expect((await send("did:plc:stranger", "/secrets")).status).toBe(403);
    expect(accounts.size).toBe(0);
  });

  it("is heard alongside the answers of someone whose account can't keep them", async () => {
    cannot.add(BRAM);
    for (const heardBy of ["party", "dm"]) {
      const uri = await ask({ heardBy });
      await reply(WREN, uri);
      await reply(BRAM, uri);
      expect(await heard(DM, uri)).toEqual([BRAM, WREN]);
    }
    expect([accounts.size, withAntiphony.length]).toEqual([2, 2]);
    expect(await store.listFailures()).toEqual([]);
  });

  it("stays with Antiphony, and isn't left in their account too, when Antiphony can't get in", async () => {
    broken.take = new Error("refused");
    const uri = await ask({ heardBy: "party" });
    expect((await reply(WREN, uri)).status).toBe(201);
    expect([accounts.size, withAntiphony.length]).toEqual([0, 1]);
    expect(await heard(DM, uri)).toEqual([WREN]);
    expect((await store.listFailures()).map((f) => f.kind)).toContain("recording");
  });

  it("goes from the campaign once they delete it from their account, whoever's signed in", async () => {
    const uri = await ask({ heardBy: "party" });
    await reply(WREN, uri);
    await send(WREN, "/secrets");
    accounts.clear();
    passes = [];
    await recheckSpaces(svc);
    expect(passes.sort()).toEqual([`Bardcast's pass to ${SPACE}`, `Bardcast's pass to ${privately(WREN)}`].sort());
    expect(await secrets(DM)).toEqual([]);
    expect(await heard(DM, uri)).toEqual([]);
    const { prompts } = await read<{ prompts: Array<{ answers?: object }> }>(DM, "/prompts");
    expect(prompts[0]!.answers).toEqual({ answered: [], waiting: [WREN, BRAM] });
  });

  it("keeps a secret between them and the DM, and out of the questions", async () => {
    cannot.add(BRAM);
    expect((await send(WREN, "/secrets")).status).toBe(201);
    expect((await send(BRAM, "/secrets")).status).toBe(201);
    expect([...accounts.values()].map((r) => r.did)).toEqual([WREN]);
    expect(await secrets(DM)).toEqual([BRAM, WREN]);
    expect(await secrets(WREN)).toEqual([WREN]);
    expect(await secrets(BRAM)).toEqual([BRAM]);
    expect(await store.getBehavior(WREN)).toBeNull();
  });

  it("is told in the next chapter if the party heard it, and not if only the DM did", async () => {
    await store.putCharacter(WREN, { player: WREN, displayName: "Wren", drives: [], createdAt: "2026-01-01T00:00:00Z" } as never);
    const open = await ask({ title: "Who goes first?", heardBy: "party" });
    await reply(WREN, open);
    await reply(WREN, await ask({ title: "What haven't you said?", heardBy: "dm" }));
    let told: unknown;
    const write = svc.narrative.writeChapter.bind(svc.narrative);
    svc.narrative.writeChapter = async (input) => {
      told = input.roundPrompts;
      return write(input);
    };
    await store.putVoice(WREN, { consent: true, status: "ivc", modelRef: "v", createdAt: "2026-01-01T00:00:00Z" });
    await as(DM, "/chapters", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ characterIds: [WREN] }) });
    expect(told).toMatchObject([{ title: "Who goes first?", replies: [{ characterName: "Wren", transcript: "I go over first." }] }]);
  });
});

describe("the DM's questions", () => {
  const where = () => [...questions.keys()].map(spaceOfRecordUri);

  it("are saved in the DM's account, where whoever was asked is, and not sent to Antiphony", async () => {
    await ask({ title: "Who goes first?", scene: "A bridge.", heardBy: "party" });
    expect([...questions.values()]).toEqual([{ title: "Who goes first?", text: "A bridge." }]);
    // Put to everyone, even if only the DM hears what they say.
    await ask({ heardBy: "dm" });
    await ask({ audience: [WREN], heardBy: "party" });
    expect(where()).toEqual([SPACE, SPACE, SPACE]);
    questions.clear();
    await ask({ audience: [WREN], heardBy: "dm" });
    expect(where()).toEqual([privately(WREN)]);
    expect(askedThere).toEqual([]);
  });

  it("are copied for each of several asked alone, and each answers their own", async () => {
    const uri = await ask({ audience: [WREN, BRAM], heardBy: "dm" });
    expect(where().sort()).toEqual([privately(BRAM), privately(WREN)].sort());
    for (const did of [WREN, BRAM]) await reply(did, uri);
    for (const [at, { did, answers }] of accounts) {
      expect(spaceOfRecordUri(at)).toBe(privately(did));
      expect(spaceOfRecordUri(answers!.uri)).toBe(privately(did));
    }
    expect(await heard(DM, uri)).toEqual([BRAM, WREN]);
    expect(await heard(BRAM, uri)).toEqual([BRAM]);
  });

  it("stay with Antiphony, in the same kind of space, when the DM's account can't have them", async () => {
    cannot.add(DM);
    await ask({ heardBy: "party" });
    const wrens = await ask({ audience: [WREN], heardBy: "dm" });
    expect(askedThere).toEqual([campaignSpace(CAMPAIGN), await atAntiphony(WREN)]);
    await reply(WREN, wrens);
    expect([...accounts].map(([uri, { answers }]) => [spaceOfRecordUri(uri), answers])).toEqual([[privately(WREN), undefined]]);
    expect(await heard(DM, wrens)).toEqual([WREN]);
  });

  it("are copied to Antiphony once for whoever's account can't take their answer", async () => {
    cannot.add(WREN).add(BRAM);
    for (const [heardBy, spaces] of [
      ["party", async () => [campaignSpace(CAMPAIGN)]],
      ["dm", async () => [await atAntiphony(WREN), await atAntiphony(BRAM)]],
    ] as const) {
      askedThere = [];
      const uri = await ask({ heardBy });
      for (const did of [WREN, BRAM, WREN]) expect((await reply(did, uri)).status).toBe(201);
      expect(askedThere).toEqual(await spaces());
      expect(await heard(DM, uri)).toEqual([BRAM, WREN, WREN]);
      expect(await heard(BRAM, uri)).toEqual(heardBy === "party" ? [BRAM, WREN, WREN] : [BRAM]);
    }
  });
});

describe("a player's private space with the DM", () => {
  it("holds their secrets, and is made once", async () => {
    let made = 0;
    const open = svc.campaignSpaces!.open.bind(svc.campaignSpaces);
    svc.campaignSpaces!.open = (input) => (made++, open(input));
    await send(WREN, "/secrets");
    await send(WREN, "/secrets");
    expect([...accounts.keys()].map(spaceOfRecordUri)).toEqual([privately(WREN), privately(WREN)]);
    expect(made).toBe(1);
  });

  it("is the same one for two first uses at once, and for good", async () => {
    let n = 0;
    let bothAsked = () => {};
    const both = new Promise<void>((done) => (bothAsked = done));
    svc.campaignSpaces!.open = async () => {
      const space = `${privately(WREN)}-${++n}`;
      if (n === 2) bothAsked();
      await both;
      return space;
    };
    await Promise.all([send(WREN, "/secrets"), send(WREN, "/secrets")]);
    await send(WREN, "/secrets");
    expect(n).toBe(2);
    expect(new Set([...accounts.keys()].map(spaceOfRecordUri))).toEqual(new Set([await store.getPrivateSpace(CAMPAIGN, WREN)]));
    expect(await secrets(DM)).toEqual([WREN, WREN, WREN]);
  });

  it("keeps the address it was made with, if that was before addresses were random", async () => {
    const before = spaceUri({ authority: DM, type: SpaceTypes.whisper, key: `${CAMPAIGN}:${WREN}` });
    await store.claimPrivateSpace(CAMPAIGN, WREN, before);
    const wrens = await ask({ audience: [WREN], heardBy: "dm" });
    await reply(WREN, wrens);
    await send(WREN, "/secrets");
    expect([...accounts].map(([uri, { answers }]) => [spaceOfRecordUri(uri), answers?.uri])).toEqual([[before, wrens], [before, undefined]]);
    expect(await heard(DM, wrens)).toEqual([WREN]);
    expect(await heard(BRAM, wrens)).toBeUndefined();
    expect(await secrets(DM)).toEqual([WREN]);
  });

  it("is heard by nobody when Bardcast can't tell whose it is", async () => {
    const open = await ask({ heardBy: "party" });
    const closed = await ask({ heardBy: "dm" });
    for (const promptUri of [open, closed]) {
      const uri = `${privately(WREN)}-lost/${WREN}/dev.antiphony.audio.post/${promptUri === open ? "a" : "b"}`;
      copies.add(uri);
      await store.putKeptAnswer(CAMPAIGN, promptUri, { uri, cid: "bafy", player: WREN, createdAt: "2026-01-01T00:00:00Z" });
      for (const did of [DM, WREN, BRAM]) expect(await heard(did, promptUri)).toEqual([]);
    }
  });

  it("is never stood in for by the campaign's: until there is one, what's private stays with Antiphony", async () => {
    broken.private = "refused";
    const all = await ask({ heardBy: "dm" });
    const wrens = await ask({ audience: [WREN], heardBy: "dm" });
    for (const uri of [all, wrens]) expect((await reply(WREN, uri)).status).toBe(201);
    await send(WREN, "/secrets");
    expect(accounts.size).toBe(0);
    expect(new Set(withAntiphony.map((r) => spaceOfRecordUri(r.uri)))).toEqual(new Set([spaceUri({ authority: "did:web:bardcast.app", type: SpaceTypes.whisper, key: (await atAntiphony(WREN)).skey })]));
    expect(await store.listFailures()).toEqual([]);
    // Once the DM's account can, the next one goes there, and the earlier ones are still heard.
    delete broken.private;
    await send(WREN, "/secrets");
    expect([...accounts.keys()].map(spaceOfRecordUri)).toEqual([privately(WREN)]);
    expect(await secrets(DM)).toEqual([WREN, WREN]);
    expect(await secrets(BRAM)).toEqual([]);
  });

  it("tells whoever runs Bardcast when it can't be made for no good reason, and loses nothing", async () => {
    broken.private = new PlayerRepoError("upstream", "down");
    expect((await send(WREN, "/secrets")).status).toBe(201);
    expect((await store.listFailures()).map((f) => f.kind)).toEqual(["recording"]);
    expect(await secrets(DM)).toEqual([WREN]);
  });

  it("is never read for anyone else, wherever they look", async () => {
    const all = await ask({ heardBy: "dm" });
    const wrens = await ask({ audience: [WREN], heardBy: "dm" });
    const open = await ask({ heardBy: "party" });
    for (const uri of [all, wrens]) await reply(WREN, uri);
    await send(WREN, "/secrets");
    // A record in the wrong place, as if Bardcast had got its list wrong.
    const [strayed] = [...accounts.keys()];
    await store.putKeptAnswer(CAMPAIGN, open, { uri: `${strayed}x`, cid: "bafy", player: WREN, createdAt: "2026-01-01T00:00:00Z" });
    await store.putKeptAnswer(CAMPAIGN, all, { uri: `${strayed}y`, cid: "bafy", player: BRAM, createdAt: "2026-01-01T00:00:00Z" });
    copies.add(`${strayed}x`).add(`${strayed}y`);

    const looked: string[] = [];
    const readOne = svc.ownSpace!.antiphony.read;
    svc.ownSpace!.antiphony.read = async (uri) => (looked.push(uri), readOne(uri));
    const said = [];
    for (const path of ["/prompts", "/chat", "/secrets", ...[all, wrens, open].map((uri) => `/answers?promptUri=${encodeURIComponent(uri)}`)]) said.push(await (await as(BRAM, path)).text());
    for (const uri of accounts.keys()) expect(said.join()).not.toContain(uri);
    expect(said.join()).not.toContain(strayed);
    expect(looked).toEqual([]);
    // Everything Wren said is still there for the two of them.
    for (const did of [WREN, DM]) {
      const { posts } = await read<{ posts: Array<{ kind: string }> }>(did, "/chat");
      expect(posts.filter((p) => p.kind === "answer" || p.kind === "secret")).toHaveLength(3);
    }
  });
});

describe("taking turns", () => {
  const answersIn = () => pushes.filter((p) => p.kind === "answered");

  it("reads an answer once its words come, and has everyone look again", async () => {
    transcribed = false;
    await reply(WREN, await ask({ heardBy: "party" }));
    expect((await store.getBehavior(WREN))?.exemplars).toEqual([]);
    transcribed = true;
    changes = [];
    await answerHeard(svc, [...accounts.keys()][0]!);
    expect((await store.getBehavior(WREN))?.exemplars).toEqual(["I go over first."]);
    expect(changes).toEqual([CAMPAIGN]);
  });

  it("finds the question when Antiphony holds the answer, asked in the open or alone", async () => {
    cannot.add(WREN);
    for (const heardBy of ["party", "dm"]) {
      await ask({ title: "A newer one", audience: [BRAM] });
      await reply(WREN, await ask({ heardBy }));
      await store.putBehavior(WREN, { modelRef: null, exemplars: [], sourceReplies: [], updatedAt: "2026-01-01T00:00:00Z" });
      await answerHeard(svc, withAntiphony.at(-1)!.uri);
      expect((await store.getBehavior(WREN))?.exemplars).toEqual(["I sold the map."]);
    }
  });

  it("learns nothing from a secret, but shows the DM its words", async () => {
    await send(WREN, "/secrets");
    changes = [];
    await answerHeard(svc, [...accounts.keys()][0]!);
    expect(await store.getBehavior(WREN)).toBeNull();
    expect(changes).toEqual([CAMPAIGN]);
  });

  it("ignores recordings that weren't made in a campaign", async () => {
    changes = [];
    await answerHeard(svc, `${spaceUri({ authority: WREN, type: SpaceTypes.player, key: "self" })}/${WREN}/dev.antiphony.audio.post/x`);
    await answerHeard(svc, "nonsense");
    expect(changes).toEqual([]);
  });

  it("tells the DM once, when nobody is left to wait for", async () => {
    const uri = await ask({ title: "Who goes first?", heardBy: "party" });
    await reply(WREN, uri);
    expect(answersIn()).toEqual([]);
    await reply(BRAM, uri);
    await reply(BRAM, uri);
    expect(answersIn()).toMatchObject([{ to: DM, body: "Vigil: Who goes first?" }]);
  });

  it("keeps a question only the DM hears about off their lock screen", async () => {
    await reply(WREN, await ask({ title: "What did you steal?", audience: [WREN], heardBy: "dm" }));
    expect(answersIn()).toMatchObject([{ to: DM, body: "Vigil" }]);
  });

  it("counts a place as one turn, however much there is to do in it", async () => {
    const at = { method: "POST", headers: { "content-type": "application/json" } };
    for (const [title, audience] of [["Yours, Wren?", [WREN]], ["Yours, Bram?", [BRAM]]] as const) {
      const res = await as(DM, "/place/moments", { ...at, body: JSON.stringify({ title, audience, heardBy: "party", intent: "story" }) });
      expect(res.status).toBeLessThan(300);
    }
    expect((await as(DM, "/place/open", { method: "POST" })).status).toBe(200);
    const [place] = await store.listPlaces(CAMPAIGN);
    await reply(WREN, place!.moments[0]!.promptUri!);
    expect(answersIn()).toEqual([]);
    await reply(BRAM, place!.moments[1]!.promptUri!);
    expect(answersIn()).toMatchObject([{ to: DM, body: `Vigil: ${place!.name}` }]);
  });

  it("has everyone look again at whatever anyone does, but not at them listening, or being refused", async () => {
    const uri = await ask({ audience: [WREN], heardBy: "dm" });
    expect(changes).toEqual([CAMPAIGN]);
    changes = [];
    await read(WREN, "/prompts");
    await reply(BRAM, uri);
    await as(WREN, "/heard", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chapter: 1 }) });
    expect(changes).toEqual([]);
  });

  it("can be watched by the people in it, and nobody else", async () => {
    expect((await as(WREN, "/live")).status).toBe(204);
    expect((await as(DM, "/live")).status).toBe(204);
    expect((await as("did:plc:stranger", "/live")).status).toBe(403);
  });
});

describe("the campaign as a group chat", () => {
  interface Post {
    key: string;
    kind: string;
    note?: { player: string; audioUrl?: string };
    replies?: { count: number; latest: Array<{ uri: string; player: string; to?: string }> };
  }
  const chat = async (did: string, before = "") => read<{ posts: Post[]; older?: string }>(did, `/chat${before && `?before=${encodeURIComponent(before)}`}`);
  const post = async (did: string, key: string) => (await chat(did)).posts.find((p) => p.key === key);
  const talk = async (did: string, under: string, to?: string) => {
    const res = await send(did, "/chat/replies", { under, ...(to ? { to } : {}) });
    return { status: res.status, uri: ((await res.json()) as { replyUri?: string }).replyUri };
  };
  const answerTo = async (did: string, promptUri: string) => ((await (await reply(did, promptUri)).json()) as { replyUri: string }).replyUri;

  beforeEach(async () => {
    // Each thing a minute after the last, so there's an order to them.
    let now = Date.parse("2026-01-01T00:00:00Z");
    svc.clock = () => new Date((now += 60_000));
    await as(DM, "");
  });

  it("has the question, then each answer, and the table always", async () => {
    const q = await ask({ heardBy: "party" });
    await reply(WREN, q);
    const { posts } = await chat(BRAM);
    expect(posts.map((p) => p.kind).sort()).toEqual(["answer", "question", "table"]);
    expect(posts.find((p) => p.kind === "answer")!.note).toMatchObject({ player: WREN, audioUrl: expect.stringContaining("signed") });
  });

  it("shows a private question, its answers and a secret to nobody but that player and the DM", async () => {
    const q = await ask({ heardBy: "dm", audience: [WREN] });
    await reply(WREN, q);
    await send(WREN, "/secrets");
    expect((await chat(BRAM)).posts.map((p) => p.kind)).toEqual(["table"]);
    for (const did of [WREN, DM]) expect((await chat(did)).posts.map((p) => p.kind).sort()).toEqual(["answer", "question", "secret", "table"]);
  });

  it("doesn't let a player hear another's answer to a question the DM asked everyone privately", async () => {
    const q = await ask({ heardBy: "dm" });
    await reply(WREN, q);
    expect((await chat(BRAM)).posts.map((p) => p.kind).sort()).toEqual(["question", "table"]);
  });

  it("refuses a reply under anything the party can't all see, whoever asks", async () => {
    const q = await ask({ heardBy: "dm" });
    const answer = await answerTo(WREN, q);
    const secret = ((await (await send(WREN, "/secrets")).json()) as { replyUri: string }).replyUri;
    for (const under of [q, answer, secret, "chapter.1", "nothing"]) {
      for (const did of [BRAM, WREN, DM]) expect((await talk(did, under)).status, under).toBe(404);
      expect((await as(BRAM, `/chat/replies?under=${encodeURIComponent(under)}`)).status).toBe(404);
    }
    expect((await talk("did:plc:stranger", "table")).status).not.toBe(201);
    expect((await as("did:plc:stranger", "/chat")).status).not.toBe(200);
  });

  it("keeps a reply apart from the answers: nobody's turn is taken by a joke", async () => {
    const q = await ask({ heardBy: "party" });
    expect((await talk(BRAM, q)).status).toBe(201);
    expect(await heard(DM, q)).toEqual([]);
    expect(await secrets(DM)).toEqual([]);
    const asked = await read<{ prompts: Array<{ answers: { waiting: string[] } }> }>(DM, "/prompts");
    expect(asked.prompts).toHaveLength(1);
    expect(asked.prompts[0]!.answers.waiting.sort()).toEqual([BRAM, WREN]);
    expect((await post(WREN, q))!.replies).toMatchObject({ count: 1, latest: [{ player: BRAM }] });
  });

  it("brings the latest two replies, and the rest when asked", async () => {
    const said = [await talk(WREN, "table"), await talk(BRAM, "table"), await talk(DM, "table")].map((r) => r.uri);
    expect((await post(WREN, "table"))!.replies).toMatchObject({ count: 3, latest: [{ uri: said[1] }, { uri: said[2] }] });
    const { replies } = await read<{ replies: Array<{ uri: string }> }>(WREN, "/chat/replies?under=table");
    expect(replies.map((r) => r.uri)).toEqual(said);
  });

  it("keeps it with Antiphony for someone whose account can't, and it's still no answer or secret", async () => {
    cannot.add(BRAM);
    const q = await ask({ heardBy: "party" });
    await talk(BRAM, q);
    expect((await post(WREN, q))!.replies).toMatchObject({ count: 1, latest: [{ player: BRAM }] });
    expect(await heard(DM, q)).toEqual([]);
    expect(await secrets(DM)).toEqual([]);
  });

  it("tells whoever was replied to, once, and nobody else", async () => {
    const q = await ask({ heardBy: "party" });
    const answer = await answerTo(WREN, q);
    // The first thing said after a quiet spell tells everybody.
    await talk(DM, "table");
    pushes.length = 0;
    const first = await talk(BRAM, answer);
    expect(pushes).toMatchObject([{ kind: "reply", to: WREN, title: expect.stringMatching(/replied to you$/) }]);
    pushes.length = 0;
    await talk(WREN, answer, first.uri);
    expect(pushes.map((p) => p.to)).toEqual([BRAM]);
    pushes.length = 0;
    await talk(BRAM, "table");
    await talk(WREN, answer);
    expect(pushes).toEqual([]);
    // One can't be said to follow something in another thread.
    expect((await talk(BRAM, "table", first.uri)).status).toBe(404);
  });

  it("loses a reply its player deleted from their account, and carries on", async () => {
    const { uri } = await talk(WREN, "table");
    await talk(BRAM, "table");
    accounts.delete(uri!);
    copies.delete(uri!);
    expect((await post(DM, "table"))!.replies).toMatchObject({ count: 1, latest: [{ player: BRAM }] });
    expect((await store.listTalk(CAMPAIGN)).map((t) => t.player)).toEqual([BRAM]);
  });

  it("goes back a page at a time without losing or repeating anything", async () => {
    const asked: string[] = [];
    for (let i = 0; i < 8; i++) asked.push(await ask({ heardBy: "party", title: `Q${i}` }));
    await reply(WREN, asked[0]!);
    const newest = await chat(WREN);
    const before = await chat(WREN, newest.older);
    expect(before.older).toBeUndefined();
    const all = [...before.posts, ...newest.posts].map((p) => p.key);
    expect(new Set(all).size).toBe(all.length);
    for (const uri of asked) expect(all).toContain(uri);
    expect(all.filter((k) => k === "table")).toHaveLength(1);
  });
});

describe("the path", () => {
  interface Note {
    uri: string;
    player: string;
    transcript?: string;
    to?: string;
    movable?: boolean;
  }
  interface Page {
    posts: Array<{ key: string; kind: string; note?: Note; path?: { asks?: string }; replies?: { count: number; latest: Note[] } }>;
    older?: string;
    path?: { starter?: { line: string; asks?: string } };
  }
  const chat = (did: string, before = "") => read<Page>(did, `/chat${before && `?before=${encodeURIComponent(before)}`}`);
  const post = async (did: string, key: string) => (await chat(did)).posts.find((p) => p.key === key);
  const sent = async (res: Response) => {
    const body = (await res.json()) as { replyUri?: string };
    return { status: res.status, uri: body.replyUri! };
  };
  const say = async (did: string, asks?: string) => sent(await send(did, "/chat/path", asks ? { asks } : {}));
  const respond = async (did: string, under: string, to?: string) => sent(await send(did, "/chat/replies", { under, as: "character", ...(to ? { to } : {}) }));
  const json = { "content-type": "application/json" };
  const thatWasMe = async (did: string, uri: string) => (await as(did, "/chat/path/move", { method: "POST", headers: json, body: JSON.stringify({ uri }) })).status;
  const settle = () => new Promise((done) => setTimeout(done, 5));
  const arrive = async () => {
    for (const did of [WREN, BRAM]) await as(DM, "/place/moments", { method: "POST", headers: json, body: JSON.stringify({ title: `For ${did}`, audience: [did], heardBy: "party", intent: "story" }) });
    expect((await as(DM, "/place/open", { method: "POST" })).status).toBe(200);
    await settle();
  };
  const learned = async (did: string) => (await store.getBehavior(did))?.exemplars ?? [];
  /** What the writer is given for the next chapter. */
  const write = async () => {
    let told: Array<{ title: string; path?: object; replies: Array<{ characterName: string }> }> = [];
    const wrote = svc.narrative.writeChapter.bind(svc.narrative);
    svc.narrative.writeChapter = async (input) => {
      told = (input.roundPrompts ?? []) as typeof told;
      return wrote(input);
    };
    for (const did of [WREN, BRAM]) await store.putVoice(did, { consent: true, status: "ivc", modelRef: "v", createdAt: "2026-01-01T00:00:00Z" });
    const res = await as(DM, "/chapters", { method: "POST", headers: json, body: JSON.stringify({ characterIds: [WREN, BRAM], visibility: "party" }) });
    expect(res.status).toBe(201);
    svc.narrative.writeChapter = wrote;
    return told;
  };
  let now: number;

  beforeEach(async () => {
    now = Date.parse("2026-01-01T00:00:00Z");
    svc.clock = () => new Date((now += 60_000));
    for (const [did, displayName] of [[WREN, "Wren"], [BRAM, "Bram"]] as const) await store.putCharacter(did, { player: did, displayName, drives: [], createdAt: "2026-01-01T00:00:00Z" } as never);
  });

  it("lets a character put something to everyone or to one of them, and only that one is told", async () => {
    const toAll = await say(WREN);
    expect(toAll.status).toBe(201);
    // It had been quiet, so everybody hears there's talking. After that, only whoever it's put to.
    expect(pushes.map((p) => p.kind)).toEqual(["chat", "chat"]);
    pushes.length = 0;
    const toBram = await say(WREN, BRAM);
    expect(pushes).toMatchObject([{ kind: "reply", to: BRAM, title: "Wren is talking to you" }]);
    for (const did of [WREN, BRAM, DM]) {
      const { posts } = await chat(did);
      expect(posts.filter((p) => p.path).map((p) => [p.key, p.path, p.note?.player])).toEqual([[toAll.uri, {}, WREN], [toBram.uri, { asks: BRAM }, WREN]]);
    }
    // Whoever it's put to isn't being asked by the DM.
    expect((await read<{ prompts: object[] }>(BRAM, "/prompts")).prompts).toEqual([]);
    expect(await secrets(DM)).toEqual([]);
  });

  it("saves it in the speaker's account, where the whole table hears, and a reply names the post", async () => {
    const { uri } = await say(WREN);
    await respond(BRAM, uri);
    expect([...accounts].map(([at, kept]) => [spaceOfRecordUri(at), kept])).toEqual([
      [SPACE, { did: WREN, title: "On the path" }],
      [SPACE, { did: BRAM, title: "On the path", answers: { uri, cid: "bafy" } }],
    ]);
    expect(askedThere).toEqual([]);
  });

  it("works for somebody whose account can't keep it, whichever side they're on", async () => {
    cannot.add(BRAM);
    const wrens = await say(WREN);
    const brams = await say(BRAM);
    expect((await respond(BRAM, wrens.uri)).status).toBe(201);
    expect((await respond(WREN, brams.uri)).status).toBe(201);
    expect(askedThere).toEqual([campaignSpace(CAMPAIGN)]);
    expect((await post(WREN, wrens.uri))!.replies).toMatchObject({ count: 1, latest: [{ player: BRAM, transcript: "I sold the map." }] });
    expect((await post(WREN, brams.uri))!).toMatchObject({ note: { transcript: "I sold the map." }, replies: { latest: [{ player: WREN }] } });
    expect(await store.listFailures()).toEqual([]);
  });

  it("is only for characters, and a DM who isn't playing can give them something to talk about", async () => {
    await store.putCampaign(CAMPAIGN, { ...(await store.getCampaign(CAMPAIGN))!, party: [`at://${WREN}`, `at://${BRAM}`, "at://did:plc:new"] });
    expect((await say("did:plc:new")).status).toBe(409);
    expect((await say("did:plc:stranger")).status).toBe(403);
    expect((await say(WREN, "did:plc:new")).status).toBe(404);
    expect((await say(WREN, WREN)).status).toBe(404);
    const { uri } = await say(DM);
    await respond(WREN, uri);
    expect((await store.listTalk(CAMPAIGN)).map((t) => [t.player, t.as])).toEqual([[DM, undefined], [WREN, WREN]]);
  });

  it("learns nothing until the party arrives somewhere, and then no more can be put on it", async () => {
    const { uri } = await say(WREN);
    await respond(BRAM, uri);
    await settle();
    for (const heardIt of accounts.keys()) await answerHeard(svc, heardIt);
    expect((await as(DM, "/sync", { method: "POST" })).status).toBe(200);
    expect([await learned(WREN), await learned(BRAM)]).toEqual([[], []]);
    await arrive();
    expect([await learned(WREN), await learned(BRAM)]).toEqual([["I go over first."], ["I go over first."]]);
    expect((await chat(WREN)).path).toBeUndefined();
    expect((await say(WREN)).status).toBe(409);
    // What's already been said can still be answered, as the character.
    expect((await respond(WREN, uri)).status).toBe(201);
  });

  it("learns from what had no words yet when they come", async () => {
    transcribed = false;
    const { uri } = await say(WREN);
    await arrive();
    expect(await learned(WREN)).toEqual([]);
    transcribed = true;
    await answerHeard(svc, uri);
    expect(await learned(WREN)).toEqual(["I go over first."]);
    expect((await store.listTalk(CAMPAIGN))[0]).toMatchObject({ learned: true });
  });

  it("moves what somebody said as themselves to the table, with its replies, and it never counts", async () => {
    const { uri } = await say(WREN);
    const first = await respond(BRAM, uri);
    const second = await respond(WREN, uri, first.uri);
    expect((await post(WREN, uri))!.note).toMatchObject({ movable: true });
    expect((await post(BRAM, uri))!.note!.movable).toBeUndefined();
    expect(await thatWasMe(BRAM, uri)).toBe(404);
    expect(await thatWasMe(WREN, uri)).toBe(204);
    expect(await post(WREN, uri)).toBeUndefined();
    const { replies } = await read<{ replies: Note[] }>(WREN, "/chat/replies?under=table");
    expect(replies.map((r) => [r.uri, r.to])).toEqual([[uri, undefined], [first.uri, uri], [second.uri, first.uri]]);
    await arrive();
    expect([await learned(WREN), await learned(BRAM)]).toEqual([[], []]);
    const q = await ask({ heardBy: "party" });
    for (const did of [WREN, BRAM]) await reply(did, q);
    expect((await write()).filter((r) => r.path)).toEqual([]);
  });

  it("moves one reply and leaves the rest, and can't move anything once it counts", async () => {
    const { uri } = await say(WREN);
    const joke = await respond(BRAM, uri);
    const real = await respond(BRAM, uri);
    expect(await thatWasMe(BRAM, joke.uri)).toBe(204);
    expect((await post(WREN, uri))!.replies).toMatchObject({ count: 1, latest: [{ uri: real.uri }] });
    await arrive();
    expect(await thatWasMe(WREN, uri)).toBe(409);
    expect((await post(WREN, uri))!.note!.movable).toBeUndefined();
  });

  it("doesn't count a reply from an app that doesn't know about the path", async () => {
    const { uri } = await say(WREN);
    await send(BRAM, "/chat/replies", { under: uri });
    expect((await post(WREN, uri))!.replies).toMatchObject({ count: 1 });
    await arrive();
    expect(await learned(BRAM)).toEqual([]);
    // Nor can anyone be in character anywhere else.
    const q = await ask({ heardBy: "party" });
    await respond(BRAM, q);
    expect((await store.listTalk(CAMPAIGN)).at(-1)!.as).toBeUndefined();
  });

  it("is in the next chapter once, in order, with who it was put to", async () => {
    const { uri } = await say(WREN, BRAM);
    await respond(BRAM, uri);
    await say(DM);
    expect(await write()).toMatchObject([
      { path: { askedOf: "Bram" }, replies: [{ characterName: "Wren" }, { characterName: "Bram" }] },
      { path: { dmSaid: "I go over first." }, replies: [] },
    ]);
    // Said under an old post since: only what's new goes in the one after.
    await respond(WREN, uri);
    expect(await write()).toMatchObject([{ replies: [{ characterName: "Wren" }] }]);
  });

  it("offers something to talk about when it's quiet, about whoever hasn't spoken, and never about themselves", async () => {
    expect((await chat(WREN)).path?.starter).toEqual({ line: expect.any(String) });
    await say(WREN);
    expect((await chat(BRAM)).path).toEqual({});
    now += 7 * 60 * 60 * 1000;
    expect((await chat(WREN)).path!.starter).toMatchObject({ line: expect.stringContaining("Bram"), asks: BRAM });
    expect((await chat(BRAM)).path!.starter).toEqual({ line: expect.not.stringContaining("Bram") });
  });

  it("keeps the replies to something its player deleted", async () => {
    const { uri } = await say(WREN);
    await respond(BRAM, uri);
    const lone = await say(WREN);
    for (const gone of [uri, lone.uri]) {
      accounts.delete(gone);
      copies.delete(gone);
    }
    for (let i = 0; i < 2; i++) {
      const { posts } = await chat(DM);
      expect(posts.filter((p) => p.path).map((p) => [p.key, p.note!.transcript, p.replies!.count])).toEqual([[uri, undefined, 1]]);
    }
    expect(await store.listFailures()).toEqual([]);
  });

  it("goes back through a long stretch without losing or repeating anything", async () => {
    const said: string[] = [];
    for (let i = 0; i < 30; i++) said.push(i % 7 === 3 ? await ask({ heardBy: "party" }) : (await say(i % 2 ? WREN : BRAM)).uri);
    const seen: string[] = [];
    let before: string | undefined = "";
    for (let page = 0; before !== undefined && page < 9; page++) {
      const got: Page = await chat(WREN, before);
      seen.unshift(...got.posts.map((p) => p.key).filter((k) => k !== "table"));
      before = got.older;
    }
    expect(seen).toEqual(said);
  });
});

describe("the chat as one stream", () => {
  interface Said {
    key: string;
    kind: string;
    path?: { asks?: string };
    thread?: string;
    answering?: { key: string; player?: string };
    aside?: boolean;
    replies?: object;
  }
  const stream = (did: string, before?: string) => read<{ posts: Said[]; older?: string }>(did, `/chat?stream=1${before ? `&before=${encodeURIComponent(before)}` : ""}`);
  const uriOf = async (res: Response) => ((await res.json()) as { replyUri: string }).replyUri;
  const path = async (did: string, asks?: string) => uriOf(await send(did, "/chat/path", asks ? { asks } : {}));
  const under = async (did: string, key: string, to?: string, as?: "character") => uriOf(await send(did, "/chat/replies", { under: key, ...(to ? { to } : {}), ...(as ? { as } : {}) }));

  beforeEach(async () => {
    let now = Date.parse("2026-01-01T00:00:00Z");
    svc.clock = () => new Date((now += 60_000));
    for (const [did, displayName] of [[WREN, "Wren"], [BRAM, "Bram"]] as const) await store.putCharacter(did, { player: did, displayName, drives: [], createdAt: "2026-01-01T00:00:00Z" } as never);
  });

  it("tells everybody else when a quiet campaign gets talking, once, and never what was said", async () => {
    const told = () => pushes.map(({ kind, to, title, body }) => [kind, to, title, body]);
    await path(WREN);
    expect(told()).toEqual([DM, BRAM].map((to) => ["chat", to, "Wren is talking", "Vigil"]));
    await path(BRAM);
    await under(DM, "table");
    expect(pushes).toHaveLength(2);

    // Hours later. Whoever it's said to hears that, and not both.
    let now = Date.parse("2026-01-01T09:00:00Z");
    svc.clock = () => new Date((now += 60_000));
    pushes = [];
    await path(BRAM, WREN);
    expect(told()).toEqual([
      ["reply", WREN, "Bram is talking to you", "Vigil"],
      ["chat", DM, "Bram is talking", "Vigil"],
    ]);
  });

  it("has everything in the order it was said, whatever it answers", async () => {
    const first = await path(WREN, BRAM);
    const second = await path(BRAM);
    const back = await under(BRAM, first, undefined, "character");
    const again = await under(WREN, first, back, "character");
    const late = await under(BRAM, "table");
    const { posts } = await stream(WREN);
    expect(posts.map((p) => p.key)).toEqual([first, second, back, again, late]);
    expect(posts.every((p) => !p.replies)).toBe(true);
    expect(posts[0]).toMatchObject({ path: { asks: BRAM }, thread: first });
    expect(posts[2]).toMatchObject({ path: {}, thread: first, answering: { key: first, player: WREN } });
    expect(posts[3]).toMatchObject({ thread: first, answering: { key: back, player: BRAM } });
    expect(posts[4]).toMatchObject({ thread: "table", aside: true });
    expect([posts[4]!.path, posts[4]!.answering]).toEqual([undefined, undefined]);
  });

  it("says who's talking as themselves, and a DM who isn't playing never is on the path", async () => {
    const first = await path(DM);
    const joke = await under(WREN, first);
    const inIt = await under(WREN, first, undefined, "character");
    const dm = await under(DM, first, joke);
    const table = await under(DM, "table");
    const asides = Object.fromEntries((await stream(BRAM)).posts.map((p) => [p.key, p.aside ?? false]));
    expect(asides).toEqual({ [first]: false, [joke]: true, [inIt]: false, [dm]: false, [table]: true });
  });

  it("never says what only the DM hears can be replied to, or shows it to anyone else", async () => {
    const open = await ask({ heardBy: "party" });
    await reply(WREN, open);
    const closed = await ask({ heardBy: "dm" });
    await reply(WREN, closed);
    await send(WREN, "/secrets");
    await under(BRAM, open);
    const mine = (await stream(WREN)).posts;
    expect(mine.map((p) => [p.kind, p.thread !== undefined])).toEqual(expect.arrayContaining([["question", true], ["question", false], ["secret", false]]));
    expect(mine.find((p) => p.answering)).toMatchObject({ thread: open, answering: { key: open, player: DM }, aside: true });
    const bram = (await stream(BRAM)).posts;
    expect(bram.filter((p) => p.kind === "secret")).toEqual([]);
    expect(bram.filter((p) => p.kind === "answer" && !p.aside)).toHaveLength(1);
  });

  it("goes back a page at a time without losing or repeating anything", async () => {
    const said = [await path(WREN)];
    for (let i = 0; i < 60; i++) said.push(i % 3 ? await under(BRAM, said[0]!, undefined, "character") : i % 2 ? await path(WREN) : await under(WREN, "table"));
    const seen: string[] = [];
    let before: string | undefined;
    for (let page = 0; page < 9; page++) {
      const got = await stream(DM, before);
      seen.unshift(...got.posts.map((p) => p.key));
      before = got.older;
      if (!before) break;
    }
    expect(seen).toEqual(said);
  });
});

describe("telling Bouncer who's in", () => {
  const APP = "did:web:bardcast.app";
  /** What Bouncer would answer a space's host. */
  let policies: Map<string, { readers: string[]; writers: string[] }>;
  let down: Error | undefined;
  const json = { "content-type": "application/json" };
  const post = (did: string, path: string, body: object) => createApp(svc).request(path, { method: "POST", headers: { ...json, "X-Acting-Did": did }, body: JSON.stringify(body) });
  const leave = async (did: string) => (await post(did, `/api/campaigns/${CAMPAIGN}/players/${did}/leave`, {})).status;
  const join = async (did: string) => {
    const { code } = (await (await as(DM, "/invites", { method: "POST" })).json()) as { code: string };
    return (await post(did, "/api/campaigns/join", { code })).status;
  };

  beforeEach(() => {
    policies = new Map();
    down = undefined;
    svc.managingApp = { appDid: APP, serviceAuth: {} as never };
    svc.spacePolicies = {
      put: async (space, may) => {
        if (down) throw down;
        policies.set(space, may);
      },
      delete: async (space) => void policies.delete(space),
    };
  });

  it("lets the party save in the campaign's space and never read it, and only the two of them into a private one", async () => {
    await store.putCampaign(CAMPAIGN, { ...(await store.getCampaign(CAMPAIGN))!, space: undefined as never });
    await ask({});
    expect((await send(WREN, "/secrets")).status).toBe(201);
    expect(Object.fromEntries(policies)).toEqual({
      [SPACE]: { readers: [APP, DM], writers: [DM, WREN, BRAM] },
      [privately(WREN)]: { readers: [APP, DM, WREN], writers: [DM, WREN] },
    });
  });

  it("answers as Bardcast would, for everyone, in every space", async () => {
    await send(WREN, "/secrets");
    await send(BRAM, "/secrets");
    expect(policies.size).toBe(3);
    for (const [space, may] of policies) {
      for (const repo of [APP, DM, WREN, BRAM, "did:plc:stranger"]) {
        expect([space, repo, { read: may.readers.includes(repo), write: may.writers.includes(repo) }]).toEqual([space, repo, await checkSpaceAccess(svc, { space: parseSpaceUri(space)!, appDid: APP, repo })]);
      }
    }
  });

  it("lets somebody in when they join, and out of everything when they leave", async () => {
    const LARK = "did:plc:lark";
    expect(await join(LARK)).toBe(200);
    expect(policies.get(SPACE)!.writers).toEqual([DM, WREN, BRAM, LARK]);
    await send(WREN, "/secrets");
    expect(await leave(WREN)).toBe(204);
    expect(policies.get(SPACE)!.writers).toEqual([DM, BRAM, LARK]);
    expect(policies.get(privately(WREN))).toEqual({ readers: [APP, DM], writers: [DM] });
    expect(await store.listAccessChanges(9)).toEqual([]);
  });

  it("doesn't keep anyone in because Bouncer is away: they've left, somebody is told, and it hears later", async () => {
    await join("did:plc:lark");
    down = new Error("down");
    expect(await leave(WREN)).toBe(204);
    expect((await store.getCampaign(CAMPAIGN))!.party).not.toContain(`at://${WREN}`);
    expect(policies.get(SPACE)!.writers).toContain(WREN);
    expect((await store.listFailures()).map((f) => f.kind)).toEqual(["access"]);
    await settleAccess(svc);
    expect(await store.listAccessChanges(9)).toEqual([CAMPAIGN]);
    down = undefined;
    await settleAccess(svc);
    expect(policies.get(SPACE)!.writers).not.toContain(WREN);
    expect(await store.listAccessChanges(9)).toEqual([]);
  });
});

describe("deleting a campaign", () => {
  const APP = "did:web:bardcast.app";
  let policies: Map<string, { readers: string[]; writers: string[] }>;
  const json = { "content-type": "application/json" };
  const call = (did: string | undefined, method: string, path: string, body?: object) =>
    createApp(svc).request(path, { method, headers: { ...json, ...(did ? { "X-Acting-Did": did } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const remove = async (did?: string) => (await call(did, "DELETE", `/api/campaigns/${CAMPAIGN}`)).status;
  const restore = async (did?: string) => (await call(did, "POST", `/api/campaigns/${CAMPAIGN}/restore`)).status;
  const list = async (did: string) => (await (await call(did, "GET", "/api/campaigns")).json()) as { campaigns: Array<{ id: string }>; deleted?: Array<{ id: string; title: string; goneAt: string }> };
  const access = (space: string, repo: string) => checkSpaceAccess(svc, { space: parseSpaceUri(space)!, appDid: APP, repo });

  beforeEach(() => {
    policies = new Map();
    svc.managingApp = { appDid: APP, serviceAuth: {} as never };
    svc.spacePolicies = { put: async (space, may) => void policies.set(space, may), delete: async (space) => void policies.delete(space) };
  });

  it("is only the DM's to do, and to undo", async () => {
    expect([await remove(), await remove(WREN), await remove("did:plc:stranger")]).toEqual([401, 403, 403]);
    expect(await restore(DM)).toBe(404);
    expect(await remove(DM)).toBe(204);
    expect([await restore(), await restore(WREN), await restore("did:plc:stranger"), await remove(DM)]).toEqual([401, 403, 404, 404]);
    expect(await restore(DM)).toBe(204);
    expect(await restore(DM)).toBe(404);
  });

  it("hides it from everyone, invites too, and brings it back as it was", async () => {
    const { code } = (await (await as(DM, "/invites", { method: "POST" })).json()) as { code: string };
    const join = async () => (await call("did:plc:lark", "POST", "/api/campaigns/join", { code })).status;
    changes.length = 0;
    await remove(DM);
    expect(changes).toContain(CAMPAIGN);
    for (const did of [DM, WREN]) {
      expect((await list(did)).campaigns).toEqual([]);
      for (const path of ["", "/prompts", "/chat", "/live"]) expect((await as(did, path)).status).toBe(404);
    }
    // An invite is to the chat, which is still there, so it says nothing of the campaign.
    expect(await (await call("did:plc:lark", "GET", `/api/invites/${code}`)).json()).toEqual({ chatId: "chat.vigil", title: "Vigil" });
    const [gone] = (await list(DM)).deleted!;
    expect(gone).toMatchObject({ id: CAMPAIGN, title: "Vigil", isDm: true });
    expect(gone!.goneAt.slice(0, 10)).toBe("2026-01-12");
    expect((await list(WREN)).deleted).toEqual([{ ...gone, isDm: false }]);
    expect((await list("did:plc:stranger")).deleted).toBeUndefined();

    await restore(DM);
    expect((await list(WREN)).campaigns.map((c) => c.id)).toEqual([CAMPAIGN]);
    expect((await list(DM)).deleted).toBeUndefined();
    expect(await join()).toBe(200);
  });

  it("lets nobody but Bardcast into its spaces until it's back, and loses nothing", async () => {
    const open = await ask({ heardBy: "party" });
    await reply(WREN, open);
    await send(WREN, "/secrets");
    const before = new Map(policies);
    const held = copies.size;
    expect([...before.keys()].sort()).toEqual([SPACE, privately(WREN)].sort());

    await remove(DM);
    for (const space of before.keys()) {
      expect(policies.get(space)).toEqual({ readers: [APP], writers: [] });
      // A space from before Bouncer was asked gets the same answer from us.
      expect(await access(space, APP)).toEqual({ read: true, write: false });
      for (const did of [DM, WREN, BRAM]) expect(await access(space, did)).toEqual({ read: false, write: false });
    }
    for (const did of [DM, WREN]) expect(await access(`at:space/${APP}/${SpaceTypes.campaign}/${CAMPAIGN}`, did)).toEqual({ read: false, write: false });
    await recheckSpaces(svc);
    expect([copies.size, await store.listToForget(9), await store.listFailures()]).toEqual([held, [], []]);

    await restore(DM);
    expect(policies).toEqual(before);
    expect(await heard(BRAM, open)).toEqual([WREN]);
  });

  const detail = async (did: string) => (await as(did, "/deleted")).json() as Promise<{ chapters: Array<{ id: string; index: number }>; mine: { inAccount: number; onlyHere: number }; questions: number }>;
  const removeMine = async (did: string) => (await as(did, "/deleted/mine", { method: "DELETE" })).status;

  it("tells the DM first what goes with it, and nobody else", async () => {
    cannot.add(BRAM);
    const uri = await ask({ heardBy: "party" });
    for (const did of [WREN, BRAM]) {
      await reply(did, uri);
      await send(did, "/secrets");
    }
    await store.putChapter("ch", { campaign: `at://${CAMPAIGN}`, index: 1, title: "One", status: "ready", audioRef: "x", script: [], rollLog: [], beats: [], createdAt: "2026-01-02T00:00:00Z" });
    expect((await as(WREN, "/deleting")).status).toBe(403);
    expect(await read(DM, "/deleting")).toEqual({ chapters: 1, recordings: 4, onlyHere: 2 });
  });

  it("lets each of them have their own things deleted from their account, and nobody else's", async () => {
    const open = await ask({ heardBy: "party" });
    await ask({ heardBy: "dm", audience: [WREN, BRAM] });
    for (const did of [WREN, BRAM]) await reply(did, open);
    await send(WREN, "/secrets");
    expect((await as(WREN, "/deleted")).status).toBe(404);
    expect(await removeMine(WREN)).toBe(404);
    await remove(DM);
    expect((await as("did:plc:stranger", "/deleted")).status).toBe(404);

    expect(await detail(WREN)).toMatchObject({ isDm: false, mine: { inAccount: 2, onlyHere: 0 }, questions: 0 });
    broken.remove = new PlayerRepoError("unauthorized", "signed out");
    const refused = await as(WREN, "/deleted/mine", { method: "DELETE" });
    expect([refused.status, ((await refused.json()) as { message: string }).message]).toEqual([409, expect.stringContaining("Sign out and in again")]);
    expect(await detail(WREN)).toMatchObject({ mine: { inAccount: 2 } });
    delete broken.remove;
    expect(await removeMine(WREN)).toBe(204);
    expect([...accounts.values()].map((r) => r.did)).toEqual([BRAM]);
    expect(copies.size).toBe(1);
    expect(await detail(WREN)).toMatchObject({ mine: { inAccount: 0 } });

    // The open question, and one in each player's private space.
    expect(questions.size).toBe(3);
    expect(await detail(DM)).toMatchObject({ isDm: true, questions: 3 });
    expect(await removeMine(DM)).toBe(204);
    expect([questions.size, accounts.size]).toEqual([0, 1]);
    expect(await detail(DM)).toMatchObject({ questions: 0 });

    await restore(DM);
    expect(await heard(DM, open)).toEqual([BRAM]);
    expect(await secrets(DM)).toEqual([]);
    expect((await reply(WREN, open)).status).toBe(201);
  });

  it("lets them download the chapters they could hear, until it's back", async () => {
    const audio = new InMemoryAudioStorage();
    svc.audioStorage = audio;
    for (const [index, more] of [[1, {}], [2, { visibility: "dm_draft" }], [3, { status: "script_ready" }]] as const) {
      const id = `chapter.${CAMPAIGN}.${index}`;
      await audio.put(`chapters/${CAMPAIGN}/${id}.mp3`, new Uint8Array([index]), "audio/mpeg");
      await store.putChapter(id, { campaign: `at://${CAMPAIGN}`, index, title: "Wren's \"road\"\r\nhöme", status: "ready", audioRef: "x", script: [], rollLog: [], beats: [], createdAt: "2026-01-02T00:00:00Z", ...more });
    }
    const save = (did: string, index: number) => as(did, `/deleted/chapters/chapter.${CAMPAIGN}.${index}/audio`);
    expect((await save(WREN, 1)).status).toBe(404);
    await remove(DM);
    expect((await detail(WREN)).chapters.map((c) => c.index)).toEqual([1]);
    expect((await detail(DM)).chapters.map((c) => c.index)).toEqual([1, 2]);
    const got = await save(WREN, 1);
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(new Uint8Array([1]));
    expect(got.headers.get("content-disposition")).toBe(`attachment; filename="chapter-1.mp3"; filename*=UTF-8''Vigil%2C%20chapter%201%20Wren%27s%20road%20h%C3%B6me.mp3`);
    for (const [did, index] of [[WREN, 2], [DM, 3], ["did:plc:stranger", 1]] as const) expect((await save(did, index)).status).toBe(404);
    expect((await save(DM, 2)).status).toBe(200);
    await restore(DM);
    expect((await save(WREN, 1)).status).toBe(404);
  });

  /** As if it were this long since. Nothing the schedule does in between is skipped. */
  const later = (days: number, hours = 0) => {
    const at = svc.clock().getTime() + (days * 24 + hours) * 60 * 60 * 1000;
    svc.clock = () => new Date(at);
  };
  const untilDone = async (limit = 40) => {
    let runs = 0;
    for (; (await store.getDeletedCampaign(CAMPAIGN)) && runs < limit; runs++) await deleteForGood(svc);
    return runs;
  };

  it("goes for good after seven days: nobody can reach it then, and what's theirs alone stays", async () => {
    const audio = new InMemoryAudioStorage();
    svc.audioStorage = audio;
    const key = `chapters/${CAMPAIGN}/chapter.${CAMPAIGN}.1.mp3`;
    await audio.put(key, new Uint8Array([1]), "audio/mpeg");
    await store.putChapter(`chapter.${CAMPAIGN}.1`, { campaign: `at://${CAMPAIGN}`, index: 1, title: "One", status: "ready", audioRef: "x", script: [], rollLog: [], beats: [], createdAt: "2026-01-02T00:00:00Z" });
    cannot.add(BRAM);
    const open = await ask({ heardBy: "party" });
    for (const did of [WREN, BRAM]) {
      await reply(did, open);
      await send(did, "/secrets");
      await send(did, "/chat/replies", { under: "table" });
    }
    // A second copy nobody kept a note of, and something of another campaign's.
    await svc.antiphony.createPrompt({ title: "Q", actingDid: DM, space: campaignSpace(CAMPAIGN), spaceAuthor: "actor" });
    const other = await svc.antiphony.createPrompt({ title: "Q", actingDid: DM, space: campaignSpace("campaign.other"), spaceAuthor: "actor" });
    const inAccounts = [accounts.size, questions.size];
    const alone = (await store.listSpaceKeys(CAMPAIGN)).map(({ key }) => `${SpaceTypes.whisper}/${key}`);
    expect(alone).not.toEqual([]);
    expect([copies.size > 0, withAntiphony.length > 0, policies.size > 0]).toEqual([true, true, true]);

    await remove(DM);
    later(6, 23);
    await deleteForGood(svc);
    expect((await detail(WREN)).chapters).toHaveLength(1);
    // Its time is up, but not by enough to be sure nobody's just bringing it back.
    later(0, 1.5);
    expect([await restore(DM), (await as(WREN, "/deleted")).status, await removeMine(WREN), (await list(DM)).deleted]).toEqual([404, 404, 404, undefined]);
    await deleteForGood(svc);
    expect(copies.size).toBeGreaterThan(0);

    later(0, 1);
    await untilDone();
    expect(await store.getDeletedCampaign(CAMPAIGN)).toBeNull();
    expect([copies.size, withAntiphony, promptsThere.map((p) => p.uri), policies.size]).toEqual([0, [], [other.uri], 0]);
    expect(new Set(spacesDeleted)).toEqual(new Set([...alone, `${SpaceTypes.campaign}/${CAMPAIGN}`]));
    expect([await audio.get(key), await store.listChapters(CAMPAIGN), await store.listPrompts(CAMPAIGN), await store.listTalk(CAMPAIGN), await store.listKeptBy(CAMPAIGN, WREN)]).toEqual([null, [], [], [], []]);
    expect([accounts.size, questions.size]).toEqual(inAccounts);
    expect(await store.listFailures()).toEqual([]);
  });

  it("takes as many runs as it needs, and carries on after Antiphony was away", async () => {
    for (let i = 0; i < 20; i++) await send(WREN, "/chat/replies", { under: "table" });
    await remove(DM);
    later(8);
    broken.forget = new Error("down");
    await deleteForGood(svc);
    expect((await store.listFailures()).map((f) => [f.kind, f.refs])).toEqual([["deleting", [CAMPAIGN]]]);
    // Still there to say what's left, and Antiphony can still look at its spaces.
    expect([copies.size, (await store.getDeletedCampaign(CAMPAIGN))?.id, policies.has(SPACE)]).toEqual([20, CAMPAIGN, true]);
    delete broken.forget;
    await deleteForGood(svc);
    expect(copies.size).toBe(12);
    expect(await untilDone()).toBeLessThan(5);
    expect([copies.size, policies.size]).toEqual([0, 0]);
  });

  it("isn't undone by something that was already being saved", async () => {
    const read = (await store.getCampaign(CAMPAIGN))!;
    await remove(DM);
    await store.putCampaign(CAMPAIGN, { ...read, title: "Vigil, renamed" });
    expect(await store.getCampaign(CAMPAIGN)).toBeNull();
  });

  it("tells the players, and tells them again if it's back", async () => {
    pushes = [];
    await remove(DM);
    expect(pushes.map((p) => p.to)).toEqual([WREN, BRAM]);
    expect(pushes[0]).toMatchObject({ kind: "party", title: "Your DM has deleted a campaign", url: "/campaigns" });
    expect(pushes[0]!.body).toContain("Vigil. It's gone for good on January 12");
    const { tag } = pushes[0]!;
    pushes = [];
    await restore(DM);
    expect(pushes.map((p) => [p.to, p.title, p.tag])).toEqual([WREN, BRAM].map((to) => [to, "Your DM has brought a campaign back", tag]));
  });
});

describe("leaving a campaign", () => {
  const json = { "content-type": "application/json" };
  const leave = (by: string, did: string, body: object = {}) => as(by, `/players/${did}/leave`, { method: "POST", headers: json, body: JSON.stringify(body) });
  const leaving = (by: string, did: string) => read<{ inAccount: number; onlyHere: number; unsure?: boolean }>(by, `/players/${did}/leaving`);
  const chat = (did: string) => read<{ posts: Array<{ key: string; kind: string; note?: { player: string; audioUrl?: string; transcript?: string; gone?: boolean }; replies?: { count: number } }> }>(did, "/chat");
  const uriOf = async (res: Response) => ((await res.json()) as { replyUri: string }).replyUri;
  const join = async (did: string, code: string) =>
    (await createApp(svc).request("/api/campaigns/join", { method: "POST", headers: { ...json, "X-Acting-Did": did }, body: JSON.stringify({ code }) })).status;
  const invite = async () => ((await (await as(DM, "/invites", { method: "POST" })).json()) as { code: string }).code;
  const access = async (did: string, space: string) => checkSpaceAccess(svc, { space: parseSpaceUri(space)!, appDid: "did:web:bardcast.app", repo: did });
  let open: string;

  /** Everything there is to say, once each: an answer to all, one to the DM, a secret, a reply, and something on the path. */
  const sayEverything = async (did: string) => {
    await reply(did, open);
    await reply(did, await ask({ audience: [did], heardBy: "dm" }));
    await send(did, "/secrets");
    await send(did, "/chat/replies", { under: "table" });
    return uriOf(await send(did, "/chat/path"));
  };

  beforeEach(async () => {
    let now = Date.parse("2026-01-01T00:00:00Z");
    svc.clock = () => new Date((now += 60_000));
    for (const [did, displayName] of [[WREN, "Wren"], [BRAM, "Bram"]] as const) await store.putCharacter(did, { player: did, displayName, drives: [], createdAt: "2026-01-01T00:00:00Z" } as never);
    open = await ask({ heardBy: "party" });
  });

  it("is for the player and the DM, and never for the DM themselves", async () => {
    expect((await leave(BRAM, WREN)).status).toBe(403);
    expect((await as(BRAM, `/players/${WREN}/leaving`)).status).toBe(403);
    expect((await leave("did:plc:stranger", "did:plc:stranger")).status).toBe(403);
    expect((await leave(DM, "did:plc:stranger")).status).toBe(404);
    expect((await leave(DM, DM)).status).toBe(409);
    expect((await store.getCampaign(CAMPAIGN))!.party).toHaveLength(2);
  });

  it("takes what they said from the table and from Antiphony, and leaves it in their account", async () => {
    await sayEverything(WREN);
    await sayEverything(BRAM);
    expect(await leaving(WREN, WREN)).toEqual({ inAccount: 5, onlyHere: 0 });
    pushes = [];
    expect((await leave(WREN, WREN)).status).toBe(204);
    // They're still friends.
    expect((await store.listChats(WREN)).length).toBe(1);

    for (const did of [DM, BRAM]) {
      const { posts } = await chat(did);
      expect(posts.flatMap((p) => p.note?.player ?? []).filter((p) => p === WREN)).toEqual([]);
      expect(posts.find((p) => p.key === "table")!.replies!.count).toBe(1);
      expect(await heard(did, open)).toEqual([BRAM]);
    }
    expect(await secrets(DM)).toEqual([BRAM]);
    expect([...accounts.values()].filter((a) => a.did === WREN)).toHaveLength(5);
    expect([...copies].filter((uri) => uri.includes(`/${WREN}/`))).toEqual([]);
    expect(copies.size).toBe(5);
    expect(await store.listKeptBy(CAMPAIGN, BRAM)).toHaveLength(4 + 1);
    // They're out, everywhere.
    expect((await as(WREN, "/chat")).status).toBe(403);
    for (const space of [SPACE, privately(WREN)]) expect(await access(WREN, space)).toEqual({ read: false, write: false });
    expect(await access(BRAM, SPACE)).toMatchObject({ write: true });
    // Nobody waits for them.
    const { prompts } = await read<{ prompts: Array<{ answers?: object }> }>(DM, "/prompts");
    expect(prompts[0]!.answers).toEqual({ answered: [BRAM], waiting: [] });
    // Their character is still theirs.
    expect(await store.getCharacter(WREN)).toMatchObject({ displayName: "Wren" });
    expect(pushes).toEqual([expect.objectContaining({ kind: "party", to: DM, title: "Wren has left" })]);
    expect(await store.listFailures()).toEqual([]);
  });

  it("deletes what's in their account too if they ask, and only if they do", async () => {
    await sayEverything(WREN);
    await sayEverything(BRAM);
    // The DM can't decide that for them.
    expect((await leave(DM, BRAM, { deleteRecordings: true })).status).toBe(204);
    expect([...accounts.values()].filter((a) => a.did === BRAM)).toHaveLength(5);
    expect((await leave(WREN, WREN, { deleteRecordings: true })).status).toBe(204);
    expect([...accounts.values()].map((a) => a.did)).toEqual([BRAM, BRAM, BRAM, BRAM, BRAM]);
    expect(copies.size).toBe(0);
  });

  it("doesn't let them go half done: if their account can't be reached, they're still in", async () => {
    await sayEverything(WREN);
    broken.remove = new PlayerRepoError("signed_out" as never, "no");
    const res = await leave(WREN, WREN, { deleteRecordings: true });
    expect([res.status, ((await res.json()) as { message: string }).message]).toEqual([409, expect.stringContaining("Sign out and in again")]);
    expect(await heard(DM, open)).toEqual([WREN]);
    // Keeping them needs nothing of their account.
    expect((await leave(WREN, WREN)).status).toBe(204);
  });

  it("says first what only Antiphony has, and deletes that for good", async () => {
    cannot.add(WREN);
    await sayEverything(WREN);
    await reply(BRAM, open);
    expect(await leaving(WREN, WREN)).toEqual({ inAccount: 0, onlyHere: 5 });
    expect((await leave(WREN, WREN)).status).toBe(204);
    expect(withAntiphony).toEqual([]);
    expect(await heard(DM, open)).toEqual([BRAM]);
  });

  it("says when it couldn't look everywhere", async () => {
    cannot.add(WREN);
    await reply(WREN, open);
    const { listReplies } = svc.antiphony;
    svc.antiphony.listReplies = async () => {
      throw new Error("down");
    };
    expect(await leaving(WREN, WREN)).toEqual({ inAccount: 0, onlyHere: 0, unsure: true });
    svc.antiphony.listReplies = listReplies;
  });

  it("silences them at once though Antiphony is away, and carries on deleting until it's done", async () => {
    for (let i = 0; i < 15; i++) await send(WREN, "/chat/replies", { under: "table" });
    broken.forget = new Error("down");
    expect((await leave(WREN, WREN)).status).toBe(204);
    expect((await chat(BRAM)).posts.find((p) => p.key === "table")!.replies!.count).toBe(0);
    expect(copies.size).toBe(15);
    delete broken.forget;
    await forgetWaiting(svc);
    // Not more than Antiphony takes in one go.
    expect(copies.size).toBe(3);
    await forgetWaiting(svc);
    expect([copies.size, await store.listToForget(9)]).toEqual([0, []]);
  });

  it("keeps the place of something others replied to", async () => {
    const uri = await uriOf(await send(WREN, "/chat/path"));
    await send(BRAM, "/chat/replies", { under: uri, as: "character" });
    await leave(WREN, WREN);
    const post = (await chat(DM)).posts.find((p) => p.key === uri)!;
    expect(post).toMatchObject({ note: { player: WREN, gone: true }, replies: { count: 1 } });
    expect([post.note!.audioUrl, post.note!.transcript]).toEqual([undefined, undefined]);
  });

  it("lets somebody who left back in on their old invite, and somebody the DM took out only once the DM says so", async () => {
    const code = await invite();
    await leave(WREN, WREN);
    expect(await join(WREN, code)).toBe(200);
    expect((await store.getCampaign(CAMPAIGN))!.party).toContain(`at://${WREN}`);
    pushes = [];
    expect((await leave(DM, WREN)).status).toBe(204);
    expect(pushes).toEqual([expect.objectContaining({ kind: "party", to: WREN, tag: `left.${CAMPAIGN}.${WREN}` })]);
    for (const again of [code, await invite()]) expect(await join(WREN, again)).toBe(200);
    expect((await store.getCampaign(CAMPAIGN))!.party).not.toContain(`at://${WREN}`);

    const removed = async (did: string) => (await read<{ removed?: unknown; campaign: object }>(did, "")).removed;
    expect([await removed(DM), await removed(BRAM)]).toEqual([[{ did: WREN }], undefined]);
    for (const did of [DM, BRAM]) expect((await read<{ campaign: object }>(did, "")).campaign).not.toHaveProperty("removed");
    expect((await as(BRAM, `/removed/${WREN}`, { method: "DELETE" })).status).toBe(403);
    expect((await as(DM, `/removed/${WREN}`, { method: "DELETE" })).status).toBe(204);
    expect((await store.getCampaign(CAMPAIGN))!.party).not.toContain(`at://${WREN}`);
    expect(await join(WREN, code)).toBe(200);
    expect((await store.getCampaign(CAMPAIGN))!.party).toContain(`at://${WREN}`);
  });

  it("takes back what the DM was only going to ask them, and never puts it to everyone", async () => {
    const moment = (title: string, audience: string[]) => as(DM, "/place/moments", { method: "POST", headers: json, body: JSON.stringify({ title, audience, heardBy: "party", intent: "story" }) });
    await moment("Wren's", [WREN]);
    await moment("Both", [WREN, BRAM]);
    await moment("Bram's", [BRAM]);
    await leave(DM, WREN);
    const place = (await store.listPlaces(CAMPAIGN)).at(-1)!;
    expect(place.moments.map((m) => [m.title, m.audience])).toEqual([["Both", [BRAM]], ["Bram's", [BRAM]]]);
    expect((await as(DM, "/place/open", { method: "POST" })).status).toBe(200);
  });

  it("leaves them out of the next chapter, and never uses their voice again", async () => {
    await sayEverything(WREN);
    await sayEverything(BRAM);
    for (const did of [WREN, BRAM]) await store.putVoice(did, { consent: true, status: "ivc", modelRef: `voice of ${did}`, createdAt: "2026-01-01T00:00:00Z" });
    const write = (characterIds: string[]) => as(DM, "/chapters", { method: "POST", headers: json, body: JSON.stringify({ characterIds, mode: "script_only" }) });
    // Written while they were here, voiced after they'd gone.
const wrote = svc.narrative.writeChapter.bind(svc.narrative);
    svc.narrative.writeChapter = async (input) => ({ ...(await wrote(input)), script: [{ speaker: WREN, text: "I'm off." }, { speaker: BRAM, text: "Go well." }] });
    const drafted = await write([WREN, BRAM]);
    expect(drafted.status).toBe(201);
    const { chapterId } = (await drafted.json()) as { chapterId: string };
    await leave(WREN, WREN);
    let voices: object = {};
    const render = svc.audio.render.bind(svc.audio);
    svc.audio.render = async (input) => {
      voices = input.voices;
      return render(input);
    };
    const rendered = await as(DM, `/chapters/${encodeURIComponent(chapterId)}/render`, { method: "POST", headers: json, body: "{}" });
    expect(rendered.status).toBeLessThan(300);
    expect(voices).toEqual({ [BRAM]: `voice of ${BRAM}` });
    expect((await write([WREN, BRAM])).status).toBeGreaterThanOrEqual(400);
  });
});

describe("several campaigns in one chat", () => {
  const CHAT = "chat.vigil";
  const LARK = "did:plc:lark";
  const STRANGER = "did:plc:stranger";
  const json = { "content-type": "application/json" };
  const call = (did: string | undefined, method: string, path: string, body?: object) =>
    createApp(svc).request(path, { method, headers: { ...json, ...(did ? { "X-Acting-Did": did } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const start = async (did: string, title: string, chatId: string | undefined = CHAT) => {
    const res = await call(did, "POST", "/api/campaigns", { title, ...(chatId ? { chatId } : {}) });
    return { status: res.status, id: ((await res.json()) as { id: string }).id };
  };
  const join = async (did: string, id: string) => (await call(did, "POST", `/api/campaigns/${id}/join`, { characterId: `char.${did}` })).status;
  const ended = async (did: string, id: string, now = true) => (await call(did, "PUT", `/api/campaigns/${id}/ended`, { ended: now })).status;
  const leave = (by: string, did: string, body: object = {}) => call(by, "POST", `/api/chats/${CHAT}/members/${did}/leave`, body);
  const admin = async (by: string, did: string, yes = true) => (await call(by, "PUT", `/api/chats/${CHAT}/members/${did}`, { admin: yes })).status;
  interface Seen {
    id: string;
    name: string;
    members: Array<{ did: string; admin: boolean }>;
    campaigns: Array<{ id: string; title: string; role: string | null; mayJoin: boolean; endedAt?: string }>;
    start: string;
  }
  const chats = async (did: string) => ((await (await call(did, "GET", "/api/chats")).json()) as { chats: Seen[] }).chats;
  const code = async () => ((await (await call(DM, "POST", `/api/chats/${CHAT}/invites`)).json()) as { code: string }).code;
  const partyOfCampaign = async (id: string) => (await store.getCampaign(id))!.party;

  beforeEach(async () => {
    svc.hostsByInvitation = true;
    await store.putHost({ did: DM, handle: "dana.test", addedAt: "2026-01-01T00:00:00Z" });
    for (const did of [DM, WREN, BRAM, LARK, STRANGER]) {
      const id = `char.${did}`;
      await store.putCharacter(id, { player: did, displayName: did.slice(8), drives: [], createdAt: "2026-01-01T00:00:00Z" });
      await writeSheetVersion(svc, id, {
        character: `at://${did}/app.bardcast.character.profile/x` as never,
        class: "fighter",
        abilities: { strength: 15, dexterity: 10, constitution: 14, intelligence: 8, wisdom: 12, charisma: 13 },
        features: [],
        advancements: [],
        traits: [],
        quirks: [],
        equipment: [],
        createdAt: "2026-01-01T00:00:00Z",
      });
    }
    await startMissingChats(svc);
    await store.addChatMember(CHAT, { did: LARK, admin: false, joinedAt: "2026-01-02T00:00:00Z" });
  });

  it("lets anyone in a host's chat start one and make its chapters, and nobody else's", async () => {
    pushes = [];
    const { status, id } = await start(WREN, "Salt & Iron");
    expect(status).toBe(201);
    expect(pushes.map((p) => [p.to, p.title, p.body])).toEqual([DM, BRAM, LARK].map((to) => [to, "There's a new campaign to join", "Vigil: Salt & Iron"]));
    expect((await call(WREN, "POST", "/api/campaigns", { title: "Mine" })).status).toBe(403);
    expect((await start(STRANGER, "Theirs")).status).toBe(404);
    expect(await join(BRAM, id)).toBe(200);
    const write = async () => (await call(WREN, "POST", `/api/campaigns/${id}/chapters`, { characterIds: [`char.${BRAM}`], mode: "script_only", thresholds: {} })).status;
    expect(await write()).not.toBe(403);
    // If whoever started the chat may no longer host, nobody in it may either.
    await store.deleteHost(DM);
    expect(await write()).toBe(403);
    expect((await start(WREN, "Another")).status).toBe(403);
    expect((await chats(WREN))[0]!.start).toBe("not_hosted");
  });

  it("has three running at most, however another would get going", async () => {
    const [b, c] = [(await start(WREN, "B")).id, (await start(DM, "C")).id];
    expect((await start(BRAM, "D")).status).toBe(409);
    expect((await chats(BRAM))[0]!.start).toBe("full");
    expect(await ended(WREN, b)).toBe(204);
    const d = (await start(BRAM, "D")).id;
    expect(await ended(WREN, b, false)).toBe(409);
    // One that's deleted makes room, and comes back ended if that's been taken.
    await call(DM, "DELETE", `/api/campaigns/${c}`);
    expect(await ended(WREN, b, false)).toBe(204);
    expect((await call(DM, "POST", `/api/campaigns/${c}/restore`)).status).toBe(204);
    expect((await chats(DM))[0]!.campaigns.filter((x) => !x.endedAt).map((x) => x.id).sort()).toEqual([CAMPAIGN, b, d].sort());
  });

  it("shows whoever's only in the chat what a campaign's called and who's playing, and nothing else of it", async () => {
    await reply(WREN, await ask({ heardBy: "party" }));
    expect((await chats(LARK))[0]!.campaigns).toEqual([{ id: CAMPAIGN, title: "Vigil", dm: DM, players: [WREN, BRAM], role: null, mayJoin: true }]);
    await admin(DM, LARK);
    // Every address there is answers its admin as it does somebody who isn't in it at all.
    const app = createApp(svc);
    const routes = [...new Map(app.routes.filter((r) => r.method !== "ALL" && r.path.startsWith("/api/campaigns/:campaignId")).map((r) => [`${r.method} ${r.path}`, r])).values()];
    expect(routes.length).toBeGreaterThan(30);
    for (const { method, path } of routes) {
      if (path.endsWith("/join") && !path.includes("group")) continue;
      const at = path.replace(":campaignId", CAMPAIGN).replace(":characterId", WREN).replace(":did", WREN).replace(/:\w+/g, "x");
      const answers = await Promise.all([LARK, STRANGER].map(async (did) => {
        const res = await call(did, method, at, method === "GET" ? undefined : {});
        return [res.status, await res.text()];
      }));
      expect(answers[0], `${method} ${path}`).toEqual(answers[1]);
      expect(answers[0]![0], `${method} ${path}`).toBeGreaterThanOrEqual(400);
    }
    expect(await join(STRANGER, CAMPAIGN)).toBe(404);
    expect(await chats(STRANGER)).toEqual([]);
  });

  it("is joined from the chat as a character of their own, unless the DM has taken them out", async () => {
    expect((await call(LARK, "POST", `/api/campaigns/${CAMPAIGN}/join`, { characterId: `char.${WREN}` })).status).toBe(403);
    expect(await join(LARK, CAMPAIGN)).toBe(200);
    expect(await partyOfCampaign(CAMPAIGN)).toContain(`at://${LARK}`);
    expect((await as(DM, `/players/${LARK}/leave`, { method: "POST", headers: json, body: "{}" })).status).toBe(204);
    expect(await join(LARK, CAMPAIGN)).toBe(403);
    expect((await chats(LARK))[0]!.campaigns[0]).toMatchObject({ role: null, mayJoin: false });
    // Nor by any invite.
    expect((await call(LARK, "POST", "/api/campaigns/join", { code: await code(), characterId: `char.${LARK}` })).status).toBe(200);
    expect(await partyOfCampaign(CAMPAIGN)).not.toContain(`at://${LARK}`);
  });

  it("joins only the chat with an invite when there are several to choose from", async () => {
    await start(WREN, "Salt & Iron");
    const res = await call(STRANGER, "POST", "/api/campaigns/join", { code: await code(), characterId: `char.${STRANGER}` });
    expect(await res.json()).toEqual({ chatId: CHAT, characterId: `char.${STRANGER}` });
    expect((await chats(STRANGER))[0]!.campaigns.map((c) => c.role)).toEqual([null, null]);
  });

  it("keeps an ended campaign to listen to, and takes nothing new in it", async () => {
    const open = await ask({ heardBy: "party" });
    await reply(WREN, open);
    pushes = [];
    expect([await ended(WREN, CAMPAIGN), await ended(LARK, CAMPAIGN), await ended(DM, CAMPAIGN), await ended(DM, CAMPAIGN)]).toEqual([403, 403, 204, 204]);
    expect(pushes.map((p) => [p.to, p.title])).toEqual([WREN, BRAM].map((to) => [to, "A campaign has ended"]));
    expect(await heard(BRAM, open)).toEqual([WREN]);
    for (const path of ["", "/chat", "/prompts"]) expect((await as(WREN, path)).status).toBe(200);
    const refused = [
      await reply(BRAM, open),
      await send(WREN, "/secrets"),
      await send(WREN, "/chat/replies", { under: "table" }),
      await send(WREN, "/chat/path"),
      await as(DM, "/prompts", { method: "POST", headers: json, body: JSON.stringify({ title: "Q" }) }),
      await as(DM, "/chapters", { method: "POST", headers: json, body: JSON.stringify({ characterIds: [WREN] }) }),
      await as(DM, "/place/open", { method: "POST" }),
    ];
    expect(refused.map((r) => r.status)).toEqual(refused.map(() => 409));
    expect(await join(LARK, CAMPAIGN)).toBe(409);
    expect((await as(WREN, `/players/${WREN}/leave`, { method: "POST", headers: json, body: "{}" })).status).toBe(204);
    expect(await ended(DM, CAMPAIGN, false)).toBe(204);
    expect((await send(BRAM, "/chat/replies", { under: "table" })).status).toBe(201);
  });

  describe("leaving the chat", () => {
    it("leaves every campaign in it, with one choice about their own account", async () => {
      const { id } = await start(DM, "Salt & Iron");
      await join(WREN, id);
      await join(BRAM, id);
      await reply(WREN, await ask({ heardBy: "party" }));
      const body = new FormData();
      body.append("audio", new Blob(["sound"], { type: "audio/webm" }), "a.webm");
      body.append("under", "table");
      expect((await createApp(svc).request(`/api/campaigns/${id}/chat/replies`, { method: "POST", headers: { "X-Acting-Did": WREN }, body })).status).toBe(201);
      const look = await call(WREN, "GET", `/api/chats/${CHAT}/members/${WREN}/leaving`);
      expect(await look.json()).toEqual({ inAccount: 2, onlyHere: 0 });
      expect((await call(BRAM, "GET", `/api/chats/${CHAT}/members/${WREN}/leaving`)).status).toBe(403);

      broken.remove = new PlayerRepoError("signed_out" as never, "no");
      expect((await leave(WREN, WREN, { deleteRecordings: true })).status).toBe(409);
      expect((await chats(WREN)).length).toBe(1);
      delete broken.remove;
      expect((await leave(WREN, WREN, { deleteRecordings: true })).status).toBe(204);
      expect([...accounts.values()].filter((a) => a.did === WREN)).toEqual([]);
      for (const c of [CAMPAIGN, id]) expect(await partyOfCampaign(c)).not.toContain(`at://${WREN}`);
      expect(await chats(WREN)).toEqual([]);
      expect(await join(WREN, id)).toBe(404);
      // They went by themselves, so an invite works.
      expect((await call(WREN, "POST", "/api/campaigns/join", { code: await code() })).status).toBe(200);
    });

    it("keeps an admin while there's anybody, and isn't for a DM with a campaign running", async () => {
      expect((await leave(DM, DM)).status).toBe(409);
      expect([await admin(WREN, WREN), await admin(DM, DM, false), await admin(DM, STRANGER)]).toEqual([403, 409, 404]);
      await ended(DM, CAMPAIGN);
      const alone = await leave(DM, DM);
      expect([alone.status, ((await alone.json()) as { message: string }).message]).toEqual([409, expect.stringContaining("only admin")]);
      expect(await admin(DM, WREN)).toBe(204);
      expect((await leave(DM, DM)).status).toBe(204);
      expect((await chats(WREN))[0]!.members.filter((m) => m.admin).map((m) => m.did)).toEqual([WREN]);
      // What they ended is still theirs to hear, and can't be opened again from outside.
      expect((await as(DM, "")).status).toBe(200);
      expect(await ended(DM, CAMPAIGN, false)).toBe(409);
    });

    it("can be an admin's choice, which ends what they ran and cancels every invite", async () => {
      const old = await code();
      const { id } = await start(WREN, "Salt & Iron");
      await join(BRAM, id);
      expect([(await leave(BRAM, WREN)).status, (await leave(DM, STRANGER)).status, (await leave(STRANGER, WREN)).status]).toEqual([403, 404, 404]);
      pushes = [];
      expect((await leave(DM, WREN)).status).toBe(204);
      expect(pushes.filter((p) => p.to === WREN).map((p) => p.title)).toEqual(["You're no longer in a group"]);
      expect((await store.getCampaign(id))!.endedAt).toBeDefined();
      expect(await partyOfCampaign(id)).toEqual([`at://${BRAM}`]);
      expect(await partyOfCampaign(CAMPAIGN)).toEqual([`at://${BRAM}`]);
      expect((await call(WREN, "POST", "/api/campaigns/join", { code: old })).status).toBe(404);
    });

    it("counts in a campaign that's deleted and then brought back", async () => {
      await as(DM, "", { method: "DELETE" });
      expect((await leave(WREN, WREN)).status).toBe(204);
      expect((await as(DM, "/restore", { method: "POST" })).status).toBe(204);
      expect(await partyOfCampaign(CAMPAIGN)).toEqual([`at://${BRAM}`]);
    });
  });

  it("can only be deleted, or renamed, by an admin, and deleted once it's empty", async () => {
    const remove = async (did: string) => (await call(did, "DELETE", `/api/chats/${CHAT}`)).status;
    const rename = async (did: string) => (await call(did, "PUT", `/api/chats/${CHAT}`, { name: " Friday people " })).status;
    expect([await rename(STRANGER), await rename(WREN), await rename(DM)]).toEqual([404, 403, 204]);
    expect((await chats(WREN))[0]!.name).toBe("Friday people");
    expect([await remove(WREN), await remove(DM)]).toEqual([403, 409]);
    await as(DM, "", { method: "DELETE" });
    expect(await remove(DM)).toBe(409);
    await store.forgetCampaign(CAMPAIGN);
    expect(await remove(DM)).toBe(204);
    expect(await chats(WREN)).toEqual([]);
  });
});

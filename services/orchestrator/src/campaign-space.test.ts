import { spaceRecordUri, spaceUri, SpaceTypes } from "@bardcast/domain";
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
import { answerHeard, recheckSpaces } from "./use-cases/index.js";

const WREN = "did:plc:wren";
const BRAM = "did:plc:bram";
const DM = "did:plc:dm";
const CAMPAIGN = "campaign.vigil";
const SPACE = spaceUri({ authority: DM, type: SpaceTypes.campaign, key: CAMPAIGN });

let store: InMemoryStore;
let svc: CoreServices;
/** Recordings in players' accounts, and Antiphony's copies of them. */
let accounts: Map<string, { did: string; title: string }>;
let copies: Set<string>;
/** What Antiphony holds itself. */
let withAntiphony: AntiphonyReply[];
let passes: string[];
/** Who was told to look again, and what was sent to whose phone. */
let changes: string[];
let pushes: Array<{ kind: string; to: string; title: string; body: string; tag: string }>;
/** Whether Antiphony has the words yet. */
let transcribed: boolean;
/** Whose account can't take a recording, and what else goes wrong. */
let cannot: Set<string>;
let broken: { open?: Error | "refused"; take?: Error };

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
const secrets = async (did: string) => (await read<{ secrets: Array<{ characterId: string }> }>(did, "/secrets")).secrets.map((s) => s.characterId).sort();

beforeEach(async () => {
  store = new InMemoryStore();
  accounts = new Map();
  copies = new Set();
  withAntiphony = [];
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
      requestTranscript: async () => {},
      ensureSpace: async () => {},
      createPrompt: async () => {
        const uri = `at://dev.antiphony.audio.post/p${++n}`;
        return { uri, cid: `cid-${uri}`, postId: "p", createdAt: "" };
      },
      listReplies: async (promptUri) => withAntiphony.filter((r) => r.promptUri === promptUri),
      playbackUrl: async () => undefined,
      createReply: async ({ promptUri, actingDid, space }) => {
        const uri = spaceRecordUri({ authority: "did:web:bardcast.app", type: space!.type, key: space!.skey, author: actingDid, collection: "dev.antiphony.audio.post", rkey: `r${++n}` });
        withAntiphony.push({ uri, cid: "c", promptUri, author: actingDid, authorDid: actingDid, transcript: "I sold the map.", createdAt: "2026-01-01T00:00:00Z" });
        return uri;
      },
    },
    ownSpace: {
      account: {
        save: async ({ did, title, campaignSpace }) => {
          if (cannot.has(did)) return null;
          const uri = `${campaignSpace}/${did}/dev.antiphony.audio.post/k${++n}`;
          accounts.set(uri, { did, title });
          return { uri, cid: "bafy" };
        },
        remove: async ({ uri }) => void accounts.delete(uri),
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
        forget: async (uri) => void copies.delete(uri),
        spaces: async () => (copies.size ? [SPACE] : []),
        recheck: async ({ pass }) => {
          passes.push(pass);
          for (const uri of copies) if (!accounts.has(uri)) copies.delete(uri);
        },
      },
    },
    campaignSpaces: {
      open: async ({ dm, campaignId }) => {
        if (broken.open === "refused") return null;
        if (broken.open) throw broken.open;
        return spaceUri({ authority: dm, type: SpaceTypes.campaign, key: campaignId });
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
    expect([...accounts.values()]).toEqual([
      { did: WREN, title: "Who goes first?" },
      { did: WREN, title: "What haven't you said?" },
    ]);
    expect(withAntiphony).toEqual([]);
    expect(passes).toEqual([`Bardcast's pass to ${SPACE}`, `Bardcast's pass to ${SPACE}`]);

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
    accounts.clear();
    passes = [];
    await recheckSpaces(svc);
    expect(passes).toEqual([`Bardcast's pass to ${SPACE}`]);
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

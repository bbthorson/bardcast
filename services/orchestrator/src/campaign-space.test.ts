import { campaignSpace, spaceOfRecordUri, spaceRecordUri, spaceUri, SpaceTypes, whisperSpace, type StrongRef } from "@bardcast/domain";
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
const privately = (did: string) => spaceUri({ authority: DM, type: SpaceTypes.whisper, key: `${CAMPAIGN}:${did}` });

let store: InMemoryStore;
let svc: CoreServices;
/** Recordings in players' accounts, and Antiphony's copies of them. */
let accounts: Map<string, { did: string; title: string; answers?: StrongRef }>;
/** The DM's questions, in the DM's account. */
let questions: Map<string, { title: string; text?: string }>;
let copies: Set<string>;
/** What Antiphony holds itself. */
let withAntiphony: AntiphonyReply[];
let askedThere: Array<{ type: string; skey: string }>;
let passes: string[];
/** Who was told to look again, and what was sent to whose phone. */
let changes: string[];
let pushes: Array<{ kind: string; to: string; title: string; body: string; tag: string }>;
/** Whether Antiphony has the words yet. */
let transcribed: boolean;
/** Whose account can't take a recording, and what else goes wrong. */
let cannot: Set<string>;
let broken: { open?: Error | "refused"; private?: Error | "refused"; take?: Error };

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
  questions = new Map();
  copies = new Set();
  withAntiphony = [];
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
      requestTranscript: async () => {},
      ensureSpace: async () => {},
      createPrompt: async ({ space }) => {
        askedThere.push(space);
        const uri = `at://dev.antiphony.audio.post/p${++n}`;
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
        const { type, skey } = player ? whisperSpace(campaignId, player as `did:${string}`) : campaignSpace(campaignId);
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
    expect(askedThere).toEqual([campaignSpace(CAMPAIGN), whisperSpace(CAMPAIGN, WREN)]);
    await reply(WREN, wrens);
    expect([...accounts].map(([uri, { answers }]) => [spaceOfRecordUri(uri), answers])).toEqual([[privately(WREN), undefined]]);
    expect(await heard(DM, wrens)).toEqual([WREN]);
  });

  it("are copied to Antiphony once for whoever's account can't take their answer", async () => {
    cannot.add(WREN).add(BRAM);
    for (const [heardBy, spaces] of [
      ["party", [campaignSpace(CAMPAIGN)]],
      ["dm", [whisperSpace(CAMPAIGN, WREN), whisperSpace(CAMPAIGN, BRAM)]],
    ] as const) {
      askedThere = [];
      const uri = await ask({ heardBy });
      for (const did of [WREN, BRAM, WREN]) expect((await reply(did, uri)).status).toBe(201);
      expect(askedThere).toEqual(spaces);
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

  it("is never stood in for by the campaign's: until there is one, what's private stays with Antiphony", async () => {
    broken.private = "refused";
    const all = await ask({ heardBy: "dm" });
    const wrens = await ask({ audience: [WREN], heardBy: "dm" });
    for (const uri of [all, wrens]) expect((await reply(WREN, uri)).status).toBe(201);
    await send(WREN, "/secrets");
    expect(accounts.size).toBe(0);
    expect(new Set(withAntiphony.map((r) => spaceOfRecordUri(r.uri)))).toEqual(new Set([spaceUri({ authority: "did:web:bardcast.app", type: SpaceTypes.whisper, key: `${CAMPAIGN}:${WREN}` })]));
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
    expect(pushes).toEqual([]);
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

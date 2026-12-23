import { ABILITY_SCORES, attributeOptions, STANDARD_ARRAY, type AbilityScores, type CreationAttribute, type CreationView } from "@bardcast/domain";
import { PwaEngagementChannel } from "@bardcast/engagement";
import { getBackground } from "@bardcast/srd";
import type { Hono } from "hono";
import { InMemoryStore } from "../adapters/in-memory-store.js";
import { InMemoryAudioStorage } from "../adapters/r2-audio-storage.js";
import { StubNarrativeWriter } from "../adapters/stub-narrative-writer.js";
import { StubVoiceCloner } from "../adapters/stub-voice-cloner.js";
import { createApp } from "../app.js";
import type { CoreServices } from "../ports/index.js";
import { HummingRenderer, hum, KeywordDecisionModel, signInCookie, signOutCookie, TestAccounts, TestAntiphony, TestIdentity, RECORDINGS_PATH } from "./stand-ins.js";

/**
 * People to sign in as while trying Bardcast on your own machine
 * (`npm run dev:test-users`, docs/test-users.md). Each is at a different point,
 * so every screen has someone who sees it. They get there through the app's own
 * routes, in memory: starting again puts everything back.
 *
 * Signing in here proves nothing, so nothing deployed may import this folder
 * (test-users.test.ts holds that), and main.ts only listens on this machine.
 */

const DOMAIN = "bardcast.test";

interface TestUser {
  name: string;
  did: `did:${string}`;
  about: string;
}

const user = (name: string, about: string): TestUser => ({ name, did: `did:plc:test${name.toLowerCase()}`, about });

export const TEST_USERS = {
  dana: user("Dana", "Runs The Thornwood Vigil, and is told when something breaks."),
  wren: user("Wren", "Plays in it. Has a question waiting, and a character saved in their own account."),
  bram: user("Bram", "Plays in it too. Has answered, but their account needs them to sign in again."),
  cara: user("Cara", "Partway through making a first character."),
  ilsa: user("Ilsa", "Has a character and no campaign."),
  noor: user("Noor", "Brand new: no character, no campaign."),
} as const satisfies Record<string, TestUser>;

const handleOf = (u: TestUser) => `${u.name.toLowerCase()}.${DOMAIN}`;

export interface TestUsersOptions {
  /** Where this server is, for playing recordings back. */
  baseUrl: string;
  /** Where the app is: where signing in goes back to, and the only origin let in. */
  appUrl: string;
}

export interface TestWorld {
  app: Hono;
  svc: CoreServices;
  campaignId: string;
  inviteCode: string;
}

/** Bardcast with the test users in it, each where `TEST_USERS` says they are. */
export async function testWorld(opts: TestUsersOptions): Promise<TestWorld> {
  // It all happened over the last few days, one thing after another.
  let pretend: number | null = Date.now() - 4 * 24 * 60 * 60 * 1000;
  const clock = () => (pretend === null ? new Date() : new Date((pretend += 60_000)));

  const users = new Map<string, TestUser>(Object.values(TEST_USERS).map((u) => [u.did, u]));
  const antiphony = new TestAntiphony(opts.baseUrl, clock);
  const audioStorage = new InMemoryAudioStorage();
  const accounts = new TestAccounts();
  const svc: CoreServices = {
    store: new InMemoryStore(),
    antiphony,
    narrative: new StubNarrativeWriter(),
    voice: new StubVoiceCloner(),
    audio: new HummingRenderer(audioStorage),
    audioStorage,
    identity: new TestIdentity((did) => {
      const known = users.get(did);
      return known && handleOf(known);
    }),
    decisions: new KeywordDecisionModel(),
    engagement: new PwaEngagementChannel({ apiBaseUrl: opts.baseUrl, sendPush: async () => {} }),
    playerRepo: accounts,
    operators: [TEST_USERS.dana.did],
    clock,
  };
  let inviteCode = "";
  const app = createApp(svc, { allowedOrigins: [new URL(opts.appUrl).origin] });

  // --- Signing in, in place of AT Protocol's: the same four answers the app asks for. ---
  const back = (returnTo: unknown) => {
    const path = typeof returnTo === "string" && /^\/(?![/\\])/.test(returnTo) ? returnTo : "/";
    return new URL(path, opts.appUrl).href;
  };
  const chooserUrl = (query: Record<string, string>) => `${opts.baseUrl}/atproto/as?${new URLSearchParams(query)}`;

  app.get("/atproto/session", async (c) => {
    const player = await svc.identity.resolveSession(c.req.raw.headers);
    return c.json(player ? { authenticated: true, user: { did: player.did, handle: player.handle, signedInAt: player.createdAt } } : { authenticated: false });
  });
  app.post("/atproto/login", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { handle?: string; signUp?: boolean; returnTo?: string } | null;
    const returnTo = body?.returnTo ?? "/";
    if (body?.signUp) return c.json({ url: chooserUrl({ returnTo }) });
    const handle = body?.handle ?? "";
    const known = [...users.values()].find((u) => handleOf(u) === handle || u.did === handle);
    // Anyone else at this domain is somebody new, so there's no end of new players.
    const name = handle.endsWith(`.${DOMAIN}`) ? handle.slice(0, -DOMAIN.length - 1) : "";
    if (!known && !/^[a-z0-9-]+$/.test(name)) return c.json({ error: "handle_not_found" }, 400);
    const who = known ?? user(name.charAt(0).toUpperCase() + name.slice(1), "New.");
    users.set(who.did, who);
    return c.json({ url: chooserUrl({ did: who.did, returnTo }) });
  });
  app.post("/atproto/logout", (c) => c.json({ ok: true }, 200, { "set-cookie": signOutCookie }));

  /** With `did`, signs in and goes back to the app. Without, a page to choose from. */
  app.get("/atproto/as", async (c) => {
    const who = users.get(c.req.query("did") ?? "");
    if (!who) return c.html(chooser([...users.values()], c.req.query("returnTo") ?? "/", inviteCode));
    accounts.signedOut.delete(who.did);
    return c.body(null, 302, { location: back(c.req.query("returnTo")), "set-cookie": signInCookie(who.did) });
  });

  /** What a test user's own account holds, as anyone could read it. */
  app.get("/test-users/accounts/:did", (c) => c.json(Object.fromEntries(accounts.records.get(c.req.param("did")) ?? [])));

  app.get(`${RECORDINGS_PATH}/:rkey`, (c) => {
    const audio = antiphony.recording(c.req.param("rkey"));
    return audio ? c.body(audio.stream(), 200, { "content-type": audio.type }) : c.notFound();
  });

  /** Do something as someone, the way the app would. */
  const as =
    (who: TestUser) =>
    async <T = unknown>(method: string, path: string, body?: object | FormData): Promise<T> => {
      const json = body && !(body instanceof FormData);
      const res = await app.request(path, {
        method,
        headers: { cookie: signInCookie(who.did), ...(json ? { "content-type": "application/json" } : {}) },
        ...(body ? { body: json ? JSON.stringify(body) : (body as FormData) } : {}),
      });
      if (!res.ok) throw new Error(`${who.name}: ${method} ${path} answered ${res.status}: ${await res.text()}`);
      return (res.status === 204 ? undefined : await res.json()) as T;
    };

  const makeCharacter = async (who: TestUser, name: string, words: string, opts: { toAccount?: boolean; stopAfter?: number } = {}): Promise<string> => {
    const ask = as(who);
    let view = await ask<CreationView>("POST", "/api/creations");
    const at = `/api/creations/${encodeURIComponent(view.id)}`;
    for (let step = 0; view.creation.status === "talking"; step++) {
      if (step === opts.stopAfter) return view.id;
      if (step > 60) throw new Error(`${name} never got finished`);
      const last = view.creation.turns.at(-1)!;
      if (last.kind === "opener") view = await ask("POST", `${at}/answer`, { text: words });
      else if (last.kind === "name") view = await ask("POST", `${at}/name`, { name });
      else {
        const value = last.candidates?.[0] ?? Object.keys(attributeOptions(last.attribute as CreationAttribute))[0]!;
        view = await ask("POST", `${at}/pick`, { attribute: last.attribute!, value });
      }
    }
    if (!view.creation.name.confirmed) await ask("POST", `${at}/name`, { name });
    const { creation } = await ask<CreationView>("POST", `${at}/propose`);
    const [first, second] = getBackground(creation.settled.background!.value)!.abilityScores;
    const saved = await ask<{ characterId: string }>("POST", `${at}/confirm`, {
      abilities: creation.suggestedAbilities ?? (Object.fromEntries(ABILITY_SCORES.map((a, i) => [a, STANDARD_ARRAY[i]])) as AbilityScores),
      backgroundIncreases: { [first!]: 2, [second!]: 1 },
      ...(opts.toAccount ? { toAccount: true } : {}),
    });
    return saved.characterId;
  };

  const { dana, wren, bram, cara, ilsa } = TEST_USERS;
  accounts.signedOut.add(bram.did);
  const wrenId = await makeCharacter(wren, "Wren Ashdown", "I'm an elf ranger. I was a soldier until my patrol went into the fog without me.", { toAccount: true });
  const bramId = await makeCharacter(bram, "Bram Oxley", "A dwarf cleric. I was an acolyte, and I still owe the temple money.", { toAccount: true });
  await makeCharacter(ilsa, "Ilsa Marrow", "A human rogue. I was a criminal, and now I only steal from people who deserve it.");
  await makeCharacter(cara, "Tamsin Vole", "Somebody quiet, who watches from the back of the room.", { stopAfter: 2 });
  await as(wren)("POST", "/api/voice/consent");
  await as(bram)("POST", "/api/voice/consent");

  const { id: campaignId } = await as(dana)<{ id: string }>("POST", "/api/campaigns", { title: "The Thornwood Vigil", premise: "A hush has fallen over the northern woods." });
  const table = `/api/campaigns/${encodeURIComponent(campaignId)}`;
  inviteCode = (await as(dana)<{ code: string }>("POST", `${table}/invites`)).code;
  await as(wren)("POST", "/api/campaigns/join", { code: inviteCode, characterId: wrenId });
  await as(bram)("POST", "/api/campaigns/join", { code: inviteCode, characterId: bramId });

  const askAll = async (title: string, scene: string, heardBy: "party" | "dm") =>
    (await as(dana)<{ antiphonyPromptUri: string }>("POST", `${table}/prompts`, { title, scene, heardBy })).antiphonyPromptUri;
  const say = (text: string, fields: Record<string, string> = {}) => {
    const form = new FormData();
    form.append("audio", new Blob([hum(3)], { type: "audio/wav" }), "answer.wav");
    for (const [k, v] of Object.entries({ ...fields, text })) form.append(k, v);
    return form;
  };
  const reply = (who: TestUser, characterId: string, promptUri: string, text: string) =>
    as(who)("POST", `${table}/characters/${encodeURIComponent(characterId)}/reply`, say(text, { promptUri }));

  // One episode told, then two questions: one the party hears, and one only Dana does.
  const bridge = await askAll("What do you hear at the bridge?", "Fog, and something breathing under the planks.", "party");
  await reply(wren, wrenId, bridge, "Nothing. That's what's wrong with it. I go over first.");
  await reply(bram, bramId, bridge, "I hear my own knees, mostly. I say a prayer and follow.");
  await as(dana)("POST", `${table}/chapters`, { characterIds: [wrenId, bramId], visibility: "party" });

  const fire = await askAll("Who takes the first watch?", "The fire is low, and nobody has said it yet.", "party");
  await reply(bram, bramId, fire, "Me. I don't sleep much any more.");
  const owed = await askAll("What haven't you told the others?", "", "dm");
  await reply(bram, bramId, owed, "The temple sent me here. They think the fog belongs to them.");
  await as(wren)("POST", `${table}/secrets`, say("I've seen one of my old patrol. She was walking the wrong way."));

  pretend = null;

  return { app, svc, campaignId, inviteCode };
}

const escape = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

function chooser(users: TestUser[], returnTo: string, inviteCode: string): string {
  const row = (u: TestUser) => `<li>
    <a href="/atproto/as?${escape(new URLSearchParams({ did: u.did, returnTo }).toString())}">${escape(u.name)}</a> <code>${escape(handleOf(u))}</code>
    <p>${escape(u.about)} <a href="/test-users/accounts/${encodeURIComponent(u.did)}">Their public account</a></p></li>`;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Test users</title>
<style>body{font:17px/1.5 system-ui;max-width:36rem;margin:2rem auto;padding:0 1rem}li{margin:1rem 0}li>a{font-size:1.25rem;display:inline-block;padding:.4rem 0}p{margin:0}ul{list-style:none;padding:0}</style>
<h1>Sign in as a test user</h1><p>Nobody here is real, and it all goes back to the start when you restart the server.</p>
<ul>${users.map(row).join("")}</ul>
<p>Anyone new: sign in as any name ending in <code>.${DOMAIN}</code>.</p>
<p>To bring someone into the campaign: <a href="/atproto/as?returnTo=${encodeURIComponent(`/join?code=${inviteCode}`)}">choose who opens the invitation</a>.</p></html>`;
}

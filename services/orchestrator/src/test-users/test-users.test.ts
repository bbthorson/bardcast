import { readdirSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { TEST_USERS, testWorld, type TestWorld } from "./index.js";
import { sqliteD1 } from "../adapters/d1/sqlite-d1.js";
import { signInCookie } from "./stand-ins.js";
import copy from "./worker.js";

const { dana, wren, bram, cara, ilsa, noor } = TEST_USERS;
let world: TestWorld;
const at = { baseUrl: "http://localhost:8787", appUrl: "http://localhost:5175" };
const db = sqliteD1();

const get = async <T>(who: { did: string } | null, path: string): Promise<T> =>
  (await (await world.app.request(path, who ? { headers: { cookie: signInCookie(who.did) } } : {})).json()) as T;
const login = async (body: object) => world.app.request("/atproto/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

beforeAll(async () => {
  world = await testWorld({ ...at, db });
});

describe("the test users", () => {
  it("are each where they're said to be", async () => {
    const mine = async (who: { did: string }) => ({
      campaigns: (await get<{ campaigns: unknown[] }>(who, "/api/campaigns")).campaigns.length,
      characters: (await get<{ characters: Array<{ account?: string }> }>(who, "/api/characters")).characters.map((ch) => ch.account),
      unfinished: (await get<{ creations: Array<{ creation: { status: string } }> }>(who, "/api/creations")).creations.filter((c) => c.creation.status !== "confirmed").length,
    });
    expect(await mine(dana)).toEqual({ campaigns: 1, characters: [], unfinished: 0 });
    expect(await mine(wren)).toEqual({ campaigns: 1, characters: ["saved"], unfinished: 0 });
    expect(await mine(bram)).toEqual({ campaigns: 1, characters: ["sign_in"], unfinished: 0 });
    expect(await mine(cara)).toEqual({ campaigns: 0, characters: [], unfinished: 1 });
    expect(await mine(ilsa)).toEqual({ campaigns: 0, characters: ["ask"], unfinished: 0 });
    expect(await mine(noor)).toEqual({ campaigns: 0, characters: [], unfinished: 0 });
  });

  it("have an episode to play, a question waiting, and nothing gone wrong", async () => {
    const table = `/api/campaigns/${world.campaignId}`;
    const { prompts } = await get<{ prompts: Array<{ title: string; answers?: { waiting: string[] } }> }>(wren, `${table}/prompts`);
    expect(prompts.filter((p) => p.answers?.waiting.length).map((p) => p.title).sort()).toEqual(["What haven't you told the others?", "Who takes the first watch?"]);
    const audio = await world.app.request(`${table}/chapters/chapter.${world.campaignId}.1/audio`, { headers: { cookie: signInCookie(wren.did) } });
    expect([audio.status, audio.headers.get("content-type")]).toEqual([200, "audio/wav"]);
    expect(await get(dana, "/api/failures")).toEqual({ failures: [] });
  });

  it("are shown to each other by handle, and never to outsiders", async () => {
    const open = (who: { did: string }) => get<{ dmHandle?: string; party: Array<{ player: string; handle?: string }>; error?: string }>(who, `/api/campaigns/${world.campaignId}`);
    expect((await open(dana)).party.map((p) => p.handle)).toEqual(["wren.bardcast.test", "bram.bardcast.test"]);
    expect((await open(wren)).dmHandle).toBe("dana.bardcast.test");
    const { party } = await get<{ party: Array<{ id: string; handle: string }> }>(dana, `/api/campaigns/${world.campaignId}`);
    const wrens = party.find((p) => p.handle === "wren.bardcast.test")!;
    expect(await get(dana, `/api/campaigns/${world.campaignId}/characters/${wrens.id}`)).toMatchObject({ handle: "wren.bardcast.test" });
    expect(await open(noor)).toMatchObject({ error: "forbidden" });
  });

  it("sign in through the app's own calls, by handle, and go back where they were", async () => {
    expect(await get(null, "/atproto/session")).toEqual({ authenticated: false });
    const { url } = (await (await login({ handle: "bram.bardcast.test", returnTo: "/you" })).json()) as { url: string };
    const back = await world.app.request(url);
    expect([back.status, back.headers.get("location")]).toEqual([302, "http://localhost:5175/you"]);
    const cookie = back.headers.get("set-cookie")!.split(";")[0]!;
    expect(await (await world.app.request("/atproto/session", { headers: { cookie } })).json()).toMatchObject({ authenticated: true, user: { did: bram.did } });
    // Signing in again is what Bram's account was waiting for: opening the app finishes the save.
    await expect.poll(async () => (await get<{ characters: Array<{ account?: string }> }>(bram, "/api/characters")).characters[0]!.account).toBe("saved");
  });

  it("can be somebody new, but only at the test address, and never send anyone elsewhere", async () => {
    expect((await login({ handle: "pim.bardcast.test" })).status).toBe(200);
    expect((await login({ handle: "alice.bsky.social" })).status).toBe(400);
    const away = await world.app.request(`/atproto/as?did=${wren.did}&returnTo=${encodeURIComponent("//evil.example")}`);
    expect(away.headers.get("location")).toBe("http://localhost:5175/");
  });
});

describe("hosting", () => {
  const call = async (who: { did: string }, method: string, path: string, body?: object) =>
    world.app.request(path, { method, headers: { cookie: signInCookie(who.did), "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const may = async (who: { did: string }) => (await get<{ mayHost: boolean }>(who, "/api/campaigns")).mayHost;

  it("is for whoever runs Bardcast, and whoever they add, until they're taken off", async () => {
    expect([await may(dana), await may(noor)]).toEqual([true, false]);
    expect((await call(noor, "POST", "/api/campaigns", { title: "Mine" })).status).toBe(403);

    expect((await call(dana, "POST", "/api/hosts", { handle: "nobody.example" })).status).toBe(404);
    expect((await call(dana, "POST", "/api/hosts", { handle: "@Noor.bardcast.test" })).status).toBe(201);
    expect(await may(noor)).toBe(true);
    const made = await call(noor, "POST", "/api/campaigns", { title: "Mine" });
    expect(made.status).toBe(201);
    const { id } = (await made.json()) as { id: string };

    expect((await call(dana, "DELETE", `/api/hosts/${encodeURIComponent(noor.did)}`)).status).toBe(204);
    expect((await call(noor, "POST", "/api/campaigns", { title: "Another" })).status).toBe(403);
    // They keep the one they have, but nothing more is written for it.
    expect((await call(noor, "GET", `/api/campaigns/${id}`)).status).toBe(200);
    for (const path of ["", "/ch.1/render"]) expect((await call(noor, "POST", `/api/campaigns/${id}/chapters${path}`, {})).status).toBe(403);
  });

  it("can't be seen or handed out by anyone else, a host included", async () => {
    await call(dana, "POST", "/api/hosts", { handle: "wren.bardcast.test" });
    expect((await call(wren, "GET", "/api/hosts")).status).toBe(404);
    expect((await call(wren, "POST", "/api/hosts", { handle: "noor.bardcast.test" })).status).toBe(404);
    expect((await call(wren, "DELETE", `/api/hosts/${encodeURIComponent(wren.did)}`)).status).toBe(404);
    expect((await world.app.request("/api/hosts")).status).toBe(404);
    expect(await may(noor)).toBe(false);
  });
});

describe("starting again", () => {
  it("carries on from what's kept, new people included", async () => {
    await login({ handle: "pim.bardcast.test" });
    const later = await testWorld({ ...at, db });
    expect([later.campaignId, later.inviteCode]).toEqual([world.campaignId, world.inviteCode]);
    expect((await later.app.request("/atproto/as?did=did:plc:testpim")).status).toBe(302);
  });

  it("can see a deleted campaign go for good", async () => {
    const headers = { cookie: signInCookie(dana.did) };
    expect((await world.app.request(`/api/campaigns/${world.campaignId}`, { method: "DELETE", headers })).status).toBe(204);
    expect((await get<{ deleted?: unknown[] }>(wren, "/api/campaigns")).deleted).toHaveLength(1);
    expect((await world.app.request("/test-users/a-week-later", { method: "POST" })).status).toBe(303);
    expect(await get(wren, "/api/campaigns")).toMatchObject({ campaigns: [] });
    expect((await get<{ deleted?: unknown[] }>(wren, "/api/campaigns")).deleted).toBeUndefined();
    expect((await get<{ characters: unknown[] }>(wren, "/api/characters")).characters).toHaveLength(1);
    expect(await world.svc.store.listFailures()).toEqual([]);
    expect(await world.svc.antiphony.listPrompts(dana.did)).toEqual([]);
  });

  it("puts everyone back when asked", async () => {
    expect((await world.app.request("/test-users/start-over", { method: "POST" })).status).toBe(303);
    const { campaigns } = await get<{ campaigns: Array<{ id: string }> }>(dana, "/api/campaigns");
    expect(campaigns).toHaveLength(1);
    expect(campaigns[0]!.id).not.toBe(world.campaignId);
    expect((await get<{ characters: Array<{ account?: string }> }>(bram, "/api/characters")).characters[0]!.account).toBe("sign_in");
  });
});

describe("the password in front of the test copy", () => {
  const env = (password?: string) => ({
    PUBLIC_URL: "https://test.example",
    ...(password ? { TEST_PASSWORD: password } : {}),
    ASSETS: { fetch: async () => new Response("the app") },
    WORLD: { idFromName: () => "id", get: () => ({ fetch: async () => new Response("the world") }) },
  });
  const ask = (path: string, init: RequestInit = {}, password: string | undefined = "open sesame") => copy.fetch(new Request(`https://test.example${path}`, init), env(password));
  const enter = (password: string, next = "/") => ask("/test-pass", { method: "POST", body: new URLSearchParams({ password, next }) });

  it("lets nobody in without it, to anything", async () => {
    for (const path of ["/", "/dm", "/index.html", "/api/campaigns", "/atproto/as", "/test-users/accounts/x", "/healthz"]) expect([path, (await ask(path)).status]).toEqual([path, 401]);
    expect((await ask("/", { headers: { cookie: "bardcast_test_pass=00" } })).status).toBe(401);
    expect((await enter("open sesam")).status).toBe(401);
    expect((await enter("")).status).toBe(401);
  });

  it("is closed when no password is set", async () => {
    expect((await copy.fetch(new Request("https://test.example/"), env())).status).toBe(503);
  });

  it("lets in whoever has it, back where they were going and nowhere else", async () => {
    const res = await enter("open sesame", "/join?code=A");
    expect([res.status, res.headers.get("location")]).toEqual([303, "/join?code=A"]);
    const headers = { cookie: res.headers.get("set-cookie")!.split(";")[0]! };
    expect(await (await ask("/dm", { headers })).text()).toBe("the app");
    expect(await (await ask("/api/campaigns", { headers })).text()).toBe("the world");
    expect((await ask("/dm", { headers }, "changed")).status).toBe(401);
    expect((await enter("open sesame", "//evil.example")).headers.get("location")).toBe("/");
  });
});

it("the real Bardcast can't reach the test users", () => {
  const src = new URL("../", import.meta.url);
  const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts") && !f.startsWith("test-users"));
  expect(files).toContain("worker.ts");
  expect(files.filter((f) => readFileSync(new URL(f.replaceAll("\\", "/"), src), "utf8").includes("test-users"))).toEqual([]);
  // Nor the test copy the real one's things.
  const config = (name: string) => readFileSync(new URL(`../../../../${name}`, import.meta.url), "utf8");
  expect(config("wrangler.jsonc")).not.toContain("test-users");
  expect(config("wrangler.test-copy.jsonc")).not.toMatch(/d1_databases|r2_buckets|"ai"|bardcast\.app|routes/);
});

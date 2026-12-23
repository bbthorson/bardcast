import { readdirSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { TEST_USERS, testWorld, type TestWorld } from "./index.js";
import { signInCookie } from "./stand-ins.js";

const { dana, wren, bram, cara, ilsa, noor } = TEST_USERS;
let world: TestWorld;

const get = async <T>(who: { did: string } | null, path: string): Promise<T> =>
  (await (await world.app.request(path, who ? { headers: { cookie: signInCookie(who.did) } } : {})).json()) as T;
const login = async (body: object) => world.app.request("/atproto/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

beforeAll(async () => {
  world = await testWorld({ baseUrl: "http://localhost:8787", appUrl: "http://localhost:5175" });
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

it("nothing deployed can reach the test users", () => {
  const src = new URL("../", import.meta.url);
  const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts") && !f.startsWith("test-users"));
  expect(files).toContain("worker.ts");
  expect(files.filter((f) => readFileSync(new URL(f.replaceAll("\\", "/"), src), "utf8").includes("test-users"))).toEqual([]);
});

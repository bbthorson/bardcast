import { expect, it } from "vitest";
import { sqliteD1 } from "../adapters/d1/sqlite-d1.js";
import { testWorld } from "./index.js";

it("tells somebody who isn't signed in only what an invite may", async () => {
  const world = await testWorld({ baseUrl: "http://localhost:8787", appUrl: "http://localhost:5175", db: sqliteD1() });
  const look = (code: string) => world.app.request(`/api/invites/${code}/fire`);
  const res = await look(world.inviteCode);
  expect(res.headers.get("cache-control")).toBe("no-store");
  // Bram's there too, and hasn't said.
  expect(await res.json()).toEqual({ group: "The Thornwood Vigil", from: "dana.bardcast.test", friends: [{ name: "Wren Ashdown", place: 0 }] });
  expect((await look("0000000000000000")).status).toBe(404);
  // What it leads to, and the group itself, still need signing in.
  expect((await world.app.request(`/api/invites/${world.inviteCode}`)).status).toBe(401);
  expect((await world.app.request("/api/chats")).status).toBe(401);
});

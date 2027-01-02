import { expect, it } from "vitest";
import { sqliteD1 } from "../adapters/d1/sqlite-d1.js";
import { leaveChat } from "../use-cases/people.js";
import { signInCookie } from "./stand-ins.js";
import { TEST_USERS, testWorld } from "./index.js";

it("tells somebody who isn't signed in only what an invite may", async () => {
  const world = await testWorld({ baseUrl: "http://localhost:8787", appUrl: "http://localhost:5175", db: sqliteD1() });
  const look = (code: string) => world.app.request(`/api/invites/${code}/fire`);
  const res = await look(world.inviteCode);
  expect(res.headers.get("cache-control")).toBe("no-store");
  // Bram's there too, and hasn't said.
  expect(await res.json()).toEqual({ group: "The Thornwood Vigil", from: "dana.bardcast.test", friends: [{ name: "Wren Ashdown", place: 0, line: { id: expect.any(String), words: expect.any(String) } }] });
  expect((await look("0000000000000000")).status).toBe(404);
  // What it leads to, and the group itself, still need signing in.
  expect((await world.app.request(`/api/invites/${world.inviteCode}`)).status).toBe(401);
  expect((await world.app.request("/api/chats")).status).toBe(401);
});

it("plays a line to whoever has the invite, until it's taken down", async () => {
  const { app, svc, inviteCode } = await testWorld({ baseUrl: "http://localhost:8787", appUrl: "http://localhost:5175", db: sqliteD1() });
  const { dana, wren, bram, noor } = TEST_USERS;
  const call = (who: { did: string } | null, method: string, path: string, body?: FormData | object) => {
    const json = body && !(body instanceof FormData);
    return app.request(path, { method, headers: { ...(who ? { cookie: signInCookie(who.did) } : {}), ...(json ? { "content-type": "application/json" } : {}) }, ...(body ? { body: json ? JSON.stringify(body) : (body as FormData) } : {}) });
  };
  const [group] = ((await (await call(wren, "GET", "/api/chats")).json()) as { chats: Array<{ id: string }> }).chats;
  const mine = `/api/chats/${encodeURIComponent(group!.id)}/fire/line`;
  const say = (who: { did: string }, bytes: string, type = "audio/webm") => {
    const form = new FormData();
    form.append("audio", new Blob([bytes], { type }), "line.webm");
    return call(who, "POST", mine, form);
  };
  const friends = async () => ((await (await call(null, "GET", `/api/invites/${inviteCode}/fire`)).json()) as { friends: Array<{ name: string; line?: { id: string } }> }).friends;
  const play = (id: string) => call(null, "GET", `/api/invites/${inviteCode}/fire/${id}`);
  const atAntiphony = async () => (await svc.antiphony.listReplies((await svc.store.getWhisper(group!.id, "fire"))!.promptUri as never)).length;

  // Leaving one is saying yes, and whoever spoke last is first.
  expect((await say(bram, "bram one")).status).toBe(204);
  const there = await friends();
  expect(there.map((f) => f.name)).toEqual(["Bram Oxley", "Wren Ashdown"]);
  const first = await play(there[0]!.line!.id);
  expect([first.status, first.headers.get("cache-control"), await first.text()]).toEqual([200, "no-store", "bram one"]);
  // Nothing in any of it says whose account it is.
  expect(JSON.stringify([there, [...first.headers]])).not.toContain("did:");

  // A new one replaces it, there and at Antiphony.
  expect((await say(bram, "bram two")).status).toBe(204);
  expect((await play(there[0]!.line!.id)).status).toBe(404);
  expect(await atAntiphony()).toBe(2);
  expect(await (await call(bram, "GET", mine)).text()).toBe("bram two");

  // Not for somebody who isn't in it, or has nobody to be, or goes on too long.
  expect([(await say(noor, "hi")).status, (await say(dana, "hi")).status]).toEqual([404, 409]);
  expect((await say(bram, "x".repeat(2 * 1024 * 1024))).status).toBe(413);
  expect((await call(null, "GET", mine)).status).toBe(401);

  // Deleted, they sit quietly. Saying no takes them and it away.
  const wrens = (await friends()).find((f) => f.name === "Wren Ashdown")!.line!.id;
  expect((await call(bram, "DELETE", mine)).status).toBe(204);
  expect((await friends()).map((f) => [f.name, Boolean(f.line)])).toEqual([["Wren Ashdown", true], ["Bram Oxley", false]]);
  expect((await call(wren, "PUT", mine.replace("/line", ""), { there: false })).status).toBe(204);
  expect([(await play(wrens)).status, await atAntiphony()]).toEqual([404, 0]);

  // Leaving the group takes it too, and so does an invite that's been cancelled.
  await say(bram, "bram three");
  const last = (await friends())[0]!.line!.id;
  await say(wren, "wren again");
  expect((await call(wren, "POST", `/api/chats/${encodeURIComponent(group!.id)}/members/${wren.did}/leave`, {})).status).toBe(204);
  expect([(await friends()).map((f) => f.name), await atAntiphony()]).toEqual([["Bram Oxley"], 1]);
  await svc.store.deleteInvites(group!.id);
  expect((await play(last)).status).toBe(404);
});

it("keeps nothing of a group's fire once the group is gone", async () => {
  const { app, svc, campaignId } = await testWorld({ baseUrl: "http://localhost:8787", appUrl: "http://localhost:5175", db: sqliteD1() });
  const { dana, wren, bram } = TEST_USERS;
  const chatId = (await svc.store.getChatOf(campaignId))!;
  const { promptUri } = (await svc.store.getWhisper(chatId, "fire"))!;
  expect(await svc.antiphony.listReplies(promptUri as never)).toHaveLength(1);

  // The campaign's deleted, and then everyone goes.
  expect((await app.request(`/api/campaigns/${encodeURIComponent(campaignId)}`, { method: "DELETE", headers: { cookie: signInCookie(dana.did) } })).status).toBe(204);
  await svc.store.setChatAdmin(chatId, bram.did, true);
  for (const { did } of [wren, dana, bram]) await leaveChat(svc, { chatId, by: did, did: did as `did:${string}` });
  expect(await svc.antiphony.listReplies(promptUri as never)).toEqual([]);

  // The group goes with its last campaign, and so does what the lines answered.
  await app.request("/test-users/a-week-later", { method: "POST" });
  expect([await svc.store.getChat(chatId), await svc.store.getWhisper(chatId, "fire"), await svc.antiphony.playbackUrl(promptUri as never)]).toEqual([null, null, undefined]);
});

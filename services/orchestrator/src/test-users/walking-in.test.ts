import type { CampaignDetail, ChatPage } from "@bardcast/domain";
import { expect, it } from "vitest";
import { sqliteD1 } from "../adapters/d1/sqlite-d1.js";
import { joinParty, partyOf } from "../use-cases/seats.js";
import { signInCookie } from "./stand-ins.js";
import { TEST_USERS, testWorld } from "./index.js";

it("says in the chat who came in, and whether they've said anything since", async () => {
  const { app, svc, campaignId } = await testWorld({ baseUrl: "http://localhost:8787", appUrl: "http://localhost:5175", db: sqliteD1() });
  const { dana, wren, bram, noor } = TEST_USERS;
  const call = (who: { did: string }, path: string, body?: FormData) =>
    app.request(`/api/campaigns/${encodeURIComponent(campaignId)}${path}`, { method: body ? "POST" : "GET", headers: { cookie: signInCookie(who.did) }, ...(body ? { body } : {}) });
  const read = async <T>(who: { did: string }, path: string) => (await (await call(who, path)).json()) as T;
  const arrivals = async (path: string) => (await read<ChatPage>(dana, path)).posts.filter((p) => p.kind === "arrival").map((p) => p.arrived);

  const line = "{name} came in out of the rain.";
  expect(await arrivals("/chat?stream=1&arrivals=1")).toEqual([{ player: wren.did, line }, { player: bram.did, line }]);
  // An app from before there were any would refuse the page.
  expect(await arrivals("/chat?stream=1")).toEqual([]);
  expect((await call(noor, "/chat?stream=1&arrivals=1")).status).toBe(403);

  const spoken = async (who: { did: string }) => (await read<CampaignDetail>(who, "")).spoken;
  // Wren and Bram have answered things. The DM isn't playing.
  expect([await spoken(wren), await spoken(bram), await spoken(dana)]).toEqual([true, true, undefined]);

  // Somebody new hasn't, until they do.
  await svc.store.putCharacter("char.noor", { player: noor.did as `did:${string}`, displayName: "Noor Vale", drives: [], createdAt: "2026-01-01T00:00:00Z" });
  await svc.store.putSeat(campaignId, "char.noor", { ...(await svc.store.getSeat(campaignId, (await partyOf(svc, campaignId))[0]!.id))!, traits: [], sourceReplies: [] });
  await joinParty(svc, campaignId, noor.did as `did:${string}`);
  expect(await spoken(noor)).toBe(false);
  const said = new FormData();
  said.append("audio", new Blob(["hi"], { type: "audio/webm" }), "hi.webm");
  expect((await call(noor, "/chat/path", said)).status).toBe(201);
  expect(await spoken(noor)).toBe(true);
});

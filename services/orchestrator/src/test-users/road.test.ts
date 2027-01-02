import { SpaceTypes, type CampaignDetail, type ChatPage, type ChatSummary } from "@bardcast/domain";
import { expect, it, vi } from "vitest";
import { sqliteD1 } from "../adapters/d1/sqlite-d1.js";
import { checkSpaceAccess } from "../use-cases/space-access.js";
import { deleteForGood } from "../use-cases/delete-for-good.js";
import { signInCookie } from "./stand-ins.js";
import { TEST_USERS, testWorld } from "./index.js";

const { dana, wren, bram, ilsa, noor } = TEST_USERS;
type Who = { did: string };

async function world() {
  const made = await testWorld({ baseUrl: "http://localhost:8787", appUrl: "http://localhost:5175", db: sqliteD1() });
  const call = (who: Who, method: string, path: string, body?: FormData | object) => {
    const json = body && !(body instanceof FormData);
    return made.app.request(path, { method, headers: { cookie: signInCookie(who.did), ...(json ? { "content-type": "application/json" } : {}) }, ...(body ? { body: json ? JSON.stringify(body) : (body as FormData) } : {}) });
  };
  const read = async <T>(who: Who, path: string) => (await (await call(who, "GET", path)).json()) as T;
  const groups = async (who: Who) => (await read<{ chats: ChatSummary[] }>(who, "/api/chats")).chats;
  const say = (who: Who, campaignId: string, rest = "/chat/path") => {
    const form = new FormData();
    form.append("audio", new Blob(["hi"], { type: "audio/webm" }), "hi.webm");
    return call(who, "POST", `/api/campaigns/${campaignId}${rest}`, form);
  };
  const end = (ended: boolean) => call(dana, "PUT", `/api/campaigns/${made.campaignId}/ended`, { ended });
  const characterOf = async (who: Who) => (await read<{ characters: Array<{ id: string }> }>(who, "/api/characters")).characters[0]!.id;
  return { ...made, call, read, groups, say, end, characterOf };
}

it("is open only while no campaign's running", async () => {
  const { svc, campaignId, call, read, groups, say, end } = await world();
  const told = vi.spyOn(svc.engagement, "notify");
  // Nobody's needed one yet.
  expect((await groups(wren))[0]!.road).toBeUndefined();

  expect((await end(true)).status).toBe(204);
  const [group] = await groups(wren);
  const road = group!.road!;
  expect(road.open).toBe(true);
  // It isn't a campaign anywhere they're listed.
  expect(group!.campaigns.map((c) => c.id)).toEqual([campaignId]);
  expect((await read<{ campaigns: Array<{ id: string }> }>(wren, "/api/campaigns")).campaigns.map((c) => c.id)).toEqual([campaignId]);
  // Everyone's there as who they came as, the one who was the DM too, and finding them there isn't news.
  const detail = await read<CampaignDetail>(dana, `/api/campaigns/${road.id}`);
  expect(detail.party.map((p) => [p.player, p.profile?.displayName])).toEqual([[dana.did, undefined], [wren.did, "Wren Ashdown"], [bram.did, "Bram Oxley"]]);
  expect([detail.road, told.mock.calls.filter(([n]) => n.about === "arrived")]).toEqual([{}, []]);
  expect((await call(noor, "GET", `/api/campaigns/${road.id}`)).status).toBe(403);

  told.mockClear();
  expect((await say(wren, road.id)).status).toBe(201);
  expect(told.mock.calls[0]![0]).toMatchObject({ about: "chat", audience: [dana.did, bram.did] });
  // Without a character, only as themselves.
  expect((await say(dana, road.id)).status).toBe(409);
  // There's nobody to tell a secret to, and no leaving it but by leaving the group.
  expect([(await say(wren, road.id, "/secrets")).status, (await call(wren, "POST", `/api/campaigns/${road.id}/players/${wren.did}/leave`, {})).status]).toEqual([409, 409]);

  expect((await end(false)).status).toBe(204);
  expect((await groups(wren))[0]!.road).toEqual({ id: road.id, open: false });
  const resting = await say(wren, road.id);
  expect([resting.status, ((await resting.json()) as { error: string }).error]).toEqual([409, "resting"]);
  expect((await read<CampaignDetail>(wren, `/api/campaigns/${road.id}`)).road).toEqual({ resting: { id: campaignId, title: "The Thornwood Vigil", mine: true } });
  const { posts } = await read<ChatPage>(bram, `/api/campaigns/${road.id}/chat?stream=1&arrivals=1`);
  expect(posts.filter((p) => p.kind === "answer")).toHaveLength(1);
});

it("keeps what's said there out of accounts and campaigns, and learns from it once it's over", async () => {
  const { svc, campaignId, groups, say, end } = await world();
  await end(true);
  const road = (await groups(wren))[0]!.road!.id;
  await say(wren, road);
  const [said] = await svc.store.listTalk(road);
  expect(said).toMatchObject({ player: wren.did, kept: false });
  expect(said!.settled).toBeUndefined();
  expect(await svc.store.listKeptBy(road, wren.did)).toEqual([]);
  expect((await svc.store.listTalk(campaignId)).some((t) => t.uri === said!.uri)).toBe(false);

  // A quiet day, and somebody speaks again.
  const { clock } = svc;
  svc.clock = () => new Date(clock().getTime() + 25 * 60 * 60 * 1000);
  await say(bram, road);
  await vi.waitFor(async () => expect((await svc.store.listTalk(road))[0]).toMatchObject({ learned: true }));
  expect((await svc.store.listTalk(road))[1]!.settled).toBeUndefined();
  // How they talk goes with them. What it showed about them stays here.
  expect((await svc.store.getBehavior(said!.as!))!.sourceReplies).toContain(said!.uri);
  expect((await svc.store.getSeat(road, said!.as!))!.sourceReplies).toEqual([said!.uri]);
  expect((await svc.store.getSeat(campaignId, said!.as!))!.sourceReplies).not.toContain(said!.uri);

  // A campaign starting ends it too.
  await end(false);
  await vi.waitFor(async () => expect((await svc.store.listTalk(road))[1]).toMatchObject({ learned: true }));
});

it("lets anyone with a character start a group, and a friend walk in", async () => {
  const { svc, call, groups, say, characterOf } = await world();
  const told = vi.spyOn(svc.engagement, "notify");
  const characterId = await characterOf(ilsa);
  expect((await call(noor, "POST", "/api/chats", { name: "Mine", characterId })).status).toBe(404);
  const started = (await (await call(ilsa, "POST", "/api/chats", { name: "The Tuesday lot", characterId })).json()) as { chatId: string; campaignId: string };
  const [group] = await groups(ilsa);
  // She isn't a host, so there's nobody to pay for a campaign.
  expect(group).toMatchObject({ id: started.chatId, name: "The Tuesday lot", campaigns: [], start: "not_hosted", road: { id: started.campaignId, open: true } });

  const { code } = (await (await call(ilsa, "POST", `/api/chats/${started.chatId}/invites`)).json()) as { code: string };
  const joined = await call(wren, "POST", "/api/campaigns/join", { code, characterId: await characterOf(wren) });
  expect(await joined.json()).toMatchObject(started);
  expect(told.mock.calls.map(([n]) => n)).toEqual([expect.objectContaining({ about: "arrived", campaignTitle: "The Tuesday lot", audience: [ilsa.did] })]);
  expect((await say(wren, started.campaignId)).status).toBe(201);
  // Its space is the group's alone, and Bardcast standing in for a DM changes nothing about who may use it.
  const space = { authority: "did:web:bardcast.app", type: SpaceTypes.campaign, key: started.campaignId };
  const may = (repo: string) => checkSpaceAccess(svc, { space, appDid: "did:web:bardcast.app", repo });
  expect([await may(wren.did), await may(noor.did)]).toEqual([{ read: true, write: true }, { read: false, write: false }]);

  for (const name of ["Two", "Three"]) expect((await call(ilsa, "POST", "/api/chats", { name, characterId })).status).toBe(201);
  expect((await call(ilsa, "POST", "/api/chats", { name: "Four", characterId })).status).toBe(409);
});

it("loses what somebody said when they leave the group, and all of it with the last of them", async () => {
  const { svc, call, groups, say, characterOf } = await world();
  const { chatId, campaignId: road } = (await (await call(ilsa, "POST", "/api/chats", { name: "The Tuesday lot", characterId: await characterOf(ilsa) })).json()) as { chatId: string; campaignId: string };
  const { code } = (await (await call(ilsa, "POST", `/api/chats/${chatId}/invites`)).json()) as { code: string };
  await call(wren, "POST", "/api/campaigns/join", { code, characterId: await characterOf(wren) });
  await say(wren, road);
  await say(ilsa, road);
  const line = (await svc.store.getWhisper(road, "path"))!.promptUri;
  const left = async () => (await svc.antiphony.listReplies(line as never)).map((r) => r.authorDid);
  const leave = (who: Who) => call(who, "POST", `/api/chats/${chatId}/members/${who.did}/leave`, {});

  expect((await (await call(wren, "GET", `/api/chats/${chatId}/members/${wren.did}/leaving`)).json())).toEqual({ inAccount: 0, onlyHere: 1 });
  expect((await leave(wren)).status).toBe(204);
  expect([await left(), (await call(wren, "GET", `/api/campaigns/${road}`)).status]).toEqual([[ilsa.did], 403]);

  expect((await leave(ilsa)).status).toBe(204);
  expect([await groups(ilsa), await svc.store.getCampaign(road)]).toEqual([[], null]);
  for (let i = 0; i < 4; i++) await deleteForGood(svc);
  expect([await left(), await svc.store.getDeletedCampaign(road), await svc.store.getChat(chatId)]).toEqual([[], null, null]);
});

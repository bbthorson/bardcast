import type { webcrypto } from "node:crypto";
import { PwaEngagementChannel } from "@bardcast/engagement";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryStore } from "./adapters/in-memory-store.js";
import { StubAudioRenderer } from "./adapters/stub-audio-renderer.js";
import { StubDecisionModel } from "./adapters/stub-decision-model.js";
import { StubIdentityProvider } from "./adapters/stub-identity-provider.js";
import { StubNarrativeWriter } from "./adapters/stub-narrative-writer.js";
import { StubVoiceCloner } from "./adapters/stub-voice-cloner.js";
import { encryptPush, fromBase64Url, isPushEndpoint, toBase64Url, WebPushSender } from "./adapters/web-push.js";
import { createApp } from "./app.js";
import type { AntiphonyGateway, CoreServices } from "./ports/index.js";
import { generateChapter } from "./use-cases/index.js";

const WREN = "did:plc:wren";
const DM = "did:plc:dm";
const CAMPAIGN = "campaign.vigil";
const ENDPOINT = "https://fcm.googleapis.com/fcm/send/abc";

// The worked example in RFC 8291, Appendix A.
const RFC = {
  p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  serverPublic: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  serverPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  plaintext: "When I grow up, I want to be a watermelon",
  body: "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};
const device = { endpoint: ENDPOINT, keys: { p256dh: RFC.p256dh, auth: RFC.auth }, kinds: ["episode" as const] };

const ec = { name: "ECDSA", namedCurve: "P-256" };
const vapid = (await crypto.subtle.generateKey(ec, true, ["sign", "verify"])) as webcrypto.CryptoKeyPair;
const privateKey = JSON.stringify(await crypto.subtle.exportKey("jwk", vapid.privateKey));

describe("web push", () => {
  it("encrypts as RFC 8291's worked example does", async () => {
    const pub = fromBase64Url(RFC.serverPublic);
    const [x, y] = [toBase64Url(pub.slice(1, 33)), toBase64Url(pub.slice(33))];
    const jwk = { kty: "EC", crv: "P-256", x, y, ext: true };
    const ecdh = { name: "ECDH", namedCurve: "P-256" };
    const pair = {
      publicKey: await crypto.subtle.importKey("jwk", jwk, ecdh, true, []),
      privateKey: await crypto.subtle.importKey("jwk", { ...jwk, d: RFC.serverPrivate }, ecdh, true, ["deriveBits"]),
    };
    const body = await encryptPush(new TextEncoder().encode(RFC.plaintext), device.keys, { salt: fromBase64Url(RFC.salt), pair });
    expect(toBase64Url(body)).toBe(RFC.body);
  });

  it("signs for the push service it's sending to, with the key browsers subscribed to", async () => {
    const store = new InMemoryStore();
    await store.putPushSubscription(WREN, device);
    const sent = vi.fn<typeof fetch>(async () => new Response(null, { status: 201 }));
    const push = new WebPushSender({ store, privateKey, subject: "https://bardcast.app/", fetch: sent, now: () => 1_000_000 });
    await push.send(WREN, "episode", { title: "t", body: "b", url: "/", tag: "t" });

    const [url, init] = sent.mock.calls[0]!;
    expect(url).toBe(ENDPOINT);
    const [, token, key] = /^vapid t=([^,]+), k=(.+)$/.exec((init!.headers as Record<string, string>)["authorization"]!)!;
    expect(key).toBe(push.publicKey());
    const [head, claims, signature] = token!.split(".") as [string, string, string];
    expect(JSON.parse(new TextDecoder().decode(fromBase64Url(claims)))).toEqual({ aud: "https://fcm.googleapis.com", exp: 1000 + 43_200, sub: "https://bardcast.app/" });
    const verifier = await crypto.subtle.importKey("raw", fromBase64Url(key!), ec, false, ["verify"]);
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, verifier, fromBase64Url(signature), new TextEncoder().encode(`${head}.${claims}`))).toBe(true);
  });

  it("rings only the devices that asked for that kind of alert", async () => {
    const store = new InMemoryStore();
    await store.putPushSubscription(WREN, device);
    await store.putPushSubscription(WREN, { ...device, endpoint: "https://fcm.googleapis.com/both", kinds: ["episode", "question"] });
    const rung: string[] = [];
    const push = new WebPushSender({ store, privateKey, subject: "https://bardcast.app/", fetch: async (url) => (rung.push(String(url)), new Response(null, { status: 201 })) });
    await push.send(WREN, "question", { title: "t", body: "b", url: "/", tag: "t" });
    expect(rung).toEqual(["https://fcm.googleapis.com/both"]);
  });

  it("forgets a device that's gone, keeps one that's only having trouble, and never throws", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const store = new InMemoryStore();
    const replies: Record<string, () => Response> = {
      gone: () => new Response(null, { status: 410 }),
      busy: () => new Response(null, { status: 503 }),
      down: () => {
        throw new Error("offline");
      },
    };
    for (const id of Object.keys(replies)) await store.putPushSubscription(WREN, { ...device, endpoint: `https://fcm.googleapis.com/${id}` });
    const push = new WebPushSender({ store, privateKey, subject: "https://bardcast.app/", fetch: async (url) => replies[String(url).split("/").pop()!]!() });
    await push.send(WREN, "episode", { title: "t", body: "b", url: "/", tag: "t" });
    expect((await store.listPushSubscriptions(WREN)).map((d) => d.endpoint.split("/").pop())).toEqual(["busy", "down"]);
  });

  it("sends only to browsers' own push services", () => {
    for (const ok of [ENDPOINT, "https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/x", "https://wns2-by3p.notify.windows.com/w/?token=x"]) {
      expect(isPushEndpoint(ok)).toBe(true);
    }
    for (const no of ["http://fcm.googleapis.com/x", "https://169.254.169.254/", "https://fcm.googleapis.com.evil.test/", "https://evilpush.apple.com/", "https://fcm.googleapis.com:8443/", "nope"]) {
      expect(isPushEndpoint(no)).toBe(false);
    }
  });
});

describe("alerts: a new episode", () => {
  let store: InMemoryStore;
  let svc: CoreServices;
  let pushes: Array<{ kind: string; to: string; title: string; body: string; url: string; tag: string }>;
  let sendPush: () => Promise<void>;

  const as = (did: string, path: string, method = "GET", body?: unknown) =>
    createApp(svc).request(path, { method, headers: { "X-Acting-Did": did, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const heard = async (did: string) => ((await (await as(did, `/api/campaigns/${CAMPAIGN}`)).json()) as { heardThrough: number }).heardThrough;
  const tell = () =>
    generateChapter(svc, { campaignId: CAMPAIGN, characterIds: [WREN], thresholds: { minConfidentTraits: 0, minTraitConfidence: 0, minBehaviorExemplars: 0, requireVoice: false } });

  beforeEach(async () => {
    store = new InMemoryStore();
    pushes = [];
    sendPush = async () => {};
    svc = {
      store,
      antiphony: { ensureSpace: async () => {}, createPrompt: async () => ({ uri: `at:space/did:web:bardcast.app/app.bardcast.space.whisper/k/${DM}/dev.antiphony.audio.post/3kabc`, cid: "c", postId: "p", createdAt: "" }) } as unknown as AntiphonyGateway,
      narrative: new StubNarrativeWriter(),
      voice: new StubVoiceCloner(),
      audio: new StubAudioRenderer(),
      identity: new StubIdentityProvider(),
      decisions: new StubDecisionModel(),
      engagement: new PwaEngagementChannel({
        apiBaseUrl: "http://test",
        sendPush: async (p) => {
          pushes.push(p);
          await sendPush();
        },
      }),
      alerts: { publicKey: () => "key", accepts: isPushEndpoint },
      clock: () => new Date("2026-01-05T00:00:00Z"),
    };
    await store.putCampaign(CAMPAIGN, { title: "Vigil", dm: DM, party: [`at://${WREN}`, "at://did:plc:bram"], createdAt: "2026-01-01T00:00:00Z" });
    await store.putCharacter(WREN, { displayName: "Wren", player: WREN, drives: [], createdAt: "2026-01-01T00:00:00Z" } as never);
  });

  it("is announced to the players, linking to it, once it's ready", async () => {
    const { chapter } = await tell();
    expect(chapter.status).toBe("ready");
    expect(pushes.map((p) => p.to)).toEqual([WREN, "did:plc:bram"]);
    expect(pushes[0]).toMatchObject({ kind: "episode", title: "A new episode is out", body: `Vigil: ${chapter.title}`, url: `/campaigns/${CAMPAIGN}?episode=1` });
  });

  it("isn't the only thing: a question alerts the players it's for, and only them", async () => {
    const ask = (body: object) => as(DM, `/api/campaigns/${CAMPAIGN}/prompts`, "POST", body);
    await ask({ title: "Who's hungry?", heardBy: "party", audienceDids: ["did:plc:stranger"] });
    await ask({ title: "What are you hiding?", audience: [WREN], heardBy: "dm" });
    expect(pushes.map((p) => [p.to, p.body])).toEqual([
      [WREN, "Vigil: Who's hungry?"],
      ["did:plc:bram", "Vigil: Who's hungry?"],
      // A private question isn't spelled out on a lock screen.
      [WREN, "Vigil"],
    ]);
    expect(pushes.every((p) => p.kind === "question" && p.url === `/campaigns/${CAMPAIGN}?question=3kabc`)).toBe(true);
    expect(pushes[0]!.tag).not.toBe(pushes[2]!.tag);
  });

  it("nor is it only for players: a secret alerts the DM, without saying who told it", async () => {
    svc.antiphony.createReply = async () => "at://secret/1";
    const tellSecret = async () => {
      const body = new FormData();
      body.append("audio", new Blob(["x"], { type: "audio/webm" }), "a.webm");
      return (await createApp(svc).request(`/api/campaigns/${CAMPAIGN}/secrets`, { method: "POST", headers: { "X-Acting-Did": WREN }, body })).status;
    };
    expect(await tellSecret()).toBe(201);
    expect(pushes).toEqual([{ kind: "secret", to: DM, title: "A player told you a secret", body: "Vigil", url: `/campaigns/${CAMPAIGN}`, tag: "at://secret/1" }]);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    sendPush = async () => {
      throw new Error("push is down");
    };
    expect(await tellSecret()).toBe(201);
    expect((await as(DM, `/api/campaigns/${CAMPAIGN}/prompts`, "POST", { title: "Q" })).status).toBe(201);
  });

  it("isn't announced if the campaign was deleted while it was being voiced, and is there if it comes back", async () => {
    const render = svc.audio.render.bind(svc.audio);
    svc.audio.render = async (input) => {
      await as(DM, `/api/campaigns/${CAMPAIGN}`, "DELETE");
      return render(input);
    };
    await tell();
    expect(pushes.map((p) => p.kind)).toEqual(["party", "party"]);
    await as(DM, `/api/campaigns/${CAMPAIGN}/restore`, "POST");
    expect((await store.listChapters(CAMPAIGN)).map((c) => c.status)).toEqual(["ready"]);
  });

  it("is told even if the alert fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    sendPush = async () => {
      throw new Error("push is down");
    };
    expect((await tell()).chapter.status).toBe("ready");
  });

  it("stays new for each player until they play it", async () => {
    await tell();
    expect(await heard(WREN)).toBe(0);
    expect((await as(WREN, `/api/campaigns/${CAMPAIGN}/heard`, "POST", { chapter: 1 })).status).toBe(204);
    expect(await heard(WREN)).toBe(1);
    expect(await heard("did:plc:bram")).toBe(0);
    // Not told yet, so it can't be marked and then missed.
    expect((await as(WREN, `/api/campaigns/${CAMPAIGN}/heard`, "POST", { chapter: 2 })).status).toBe(404);
    expect((await as("did:plc:stranger", `/api/campaigns/${CAMPAIGN}/heard`, "POST", { chapter: 1 })).status).toBe(403);
  });

  it("lets a player turn alerts on and off for a device", async () => {
    expect(await (await as(WREN, "/api/alerts")).json()).toEqual({ publicKey: "key", operator: false });
    expect((await as(WREN, "/api/alerts/devices", "POST", { ...device, endpoint: "https://internal.test/x" })).status).toBe(400);
    expect((await as(WREN, "/api/alerts/devices", "POST", { endpoint: ENDPOINT })).status).toBe(400);
    expect((await as(WREN, "/api/alerts/devices", "POST", device)).status).toBe(200);
    expect(await store.listPushSubscriptions(WREN)).toEqual([device]);
    // Checking in without a choice keeps the one they made; someone new to the device starts with episodes only.
    const checkIn = async (did: string, kinds?: string[]) =>
      (await (await as(did, "/api/alerts/devices", "POST", { endpoint: ENDPOINT, keys: device.keys, ...(kinds ? { kinds } : {}) })).json()) as { kinds: string[] };
    expect(await checkIn(WREN, ["question"])).toEqual({ kinds: ["question"] });
    expect(await checkIn(WREN)).toEqual({ kinds: ["question"] });
    expect(await checkIn(DM)).toEqual({ kinds: ["episode"] });
    await checkIn(WREN);
    expect((await as(WREN, "/api/alerts/devices", "DELETE", { endpoint: ENDPOINT })).status).toBe(204);
    expect(await store.listPushSubscriptions(WREN)).toEqual([]);
    delete svc.alerts;
    expect(await (await as(WREN, "/api/alerts")).json()).toEqual({ publicKey: null, operator: false });
    expect((await as(WREN, "/api/alerts/devices", "POST", device)).status).toBe(501);
  });
});

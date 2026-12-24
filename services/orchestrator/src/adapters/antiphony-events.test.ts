import { P256Keypair } from "@atproto/crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import { ANTIPHONY_EVENTS_PATH, AntiphonyWebhooks } from "./antiphony-events.js";
import { buildServices } from "./index.js";

const NOW = new Date("2026-12-24T22:00:00Z");
const APP = "did:web:bardcast.app";
const URI = "at:space/did:plc:alice/app.bardcast.space.player/self/did:plc:alice/dev.antiphony.audio.post/3n5gz35hmkc2a";
const event = (over: object = {}) => ({ type: "stage.settled", uri: URI, stage: "transcribe", status: "ready", originAppId: APP, occurredAt: NOW.toISOString(), ...over });

let theirs: P256Keypair;
let another: P256Keypair;
beforeAll(async () => {
  [theirs, another] = await Promise.all([P256Keypair.create(), P256Keypair.create()]);
});

async function signed(body: unknown, key = theirs) {
  const bytes = new TextEncoder().encode(typeof body === "string" ? body : JSON.stringify(body));
  return { body: bytes.buffer as ArrayBuffer, signature: `es256=${Buffer.from(await key.sign(bytes)).toString("base64url")}` };
}

function listener() {
  const published = { key: theirs };
  let now = NOW;
  const fetchImpl = vi.fn(async () =>
    Response.json({ id: "did:web:api.antiphony.dev", verificationMethod: [{ id: "did:web:api.antiphony.dev#atproto", type: "Multikey", publicKeyMultibase: published.key.did().slice("did:key:".length) }] }),
  );
  const registerTenant = vi.fn(async () => ({}) as never);
  const events = new AntiphonyWebhooks({ client: { registerTenant }, antiphonyBaseUrl: "https://api.antiphony.dev", appDid: APP, origin: "https://bardcast.app", clock: () => now, fetchImpl: fetchImpl as never });
  const read = async (body: unknown, key?: P256Keypair) => {
    const sent = await signed(body, key);
    return events.read(sent.body, sent.signature);
  };
  return { events, read, fetchImpl, registerTenant, published, later: (ms: number) => void (now = new Date(now.getTime() + ms)) };
}

describe("what Antiphony tells us", () => {
  it("asks for it at our own address", async () => {
    const { events, registerTenant } = listener();
    await events.subscribe();
    expect(registerTenant).toHaveBeenCalledWith({ webhookUrl: `https://bardcast.app${ANTIPHONY_EVENTS_PATH}` });
  });

  it("hears that a recording's words are ready, or never will be", async () => {
    const { read } = listener();
    expect(await read(event())).toEqual({ kind: "heard", uri: URI });
    expect(await read(event({ status: "failed" }))).toEqual({ kind: "heard", uri: URI });
  });

  it("lets other news go by, kinds it has never heard of too", async () => {
    const { read } = listener();
    expect(await read(event({ stage: "waveform" }))).toEqual({ kind: "other" });
    expect(await read(event({ type: "something.new" }))).toEqual({ kind: "other" });
  });

  it("refuses anything not signed by Antiphony, about another app, or old", async () => {
    const { read, events } = listener();
    const forged = { kind: "forged" };
    expect(await read(event(), another)).toEqual(forged);
    const { signature } = await signed(event());
    expect(await events.read((await signed(event({ status: "failed" }))).body, signature)).toEqual(forged);
    expect(await events.read((await signed(event())).body, undefined)).toEqual(forged);
    expect(await read(event({ originAppId: "did:web:elsewhere.app" }))).toEqual(forged);
    expect(await read(event({ occurredAt: "2026-12-24T21:50:00Z" }))).toEqual(forged);
    expect(await read("not json")).toEqual(forged);
  });

  it("looks up a new key when the one it knows stops fitting, but not for every forgery", async () => {
    const { read, fetchImpl, published, later } = listener();
    await read(event());
    await read(event(), another);
    await read(event(), another);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    published.key = another;
    later(61_000);
    expect(await read(event(), another)).toEqual({ kind: "heard", uri: URI });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("is let in only with Antiphony's signature", async () => {
    const svc = buildServices({ auth: "stub", appBaseUrl: "http://app.test", orchestratorBaseUrl: "http://test" });
    svc.antiphonyEvents = listener().events;
    const app = createApp(svc);
    const post = async (key: P256Keypair) => {
      const sent = await signed(event(), key);
      return (await app.request(ANTIPHONY_EVENTS_PATH, { method: "POST", body: sent.body, headers: { "x-antiphony-signature": sent.signature } })).status;
    };
    expect(await post(theirs)).toBe(204);
    expect(await post(another)).toBe(401);
  });
});

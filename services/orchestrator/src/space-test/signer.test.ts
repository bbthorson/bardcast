import { generateKeyPairSync } from "node:crypto";
import { expect, it } from "vitest";
import { SpaceTestSigner, type SignerEnv } from "./signer.js";

const key = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "pem", type: "pkcs8" }).toString();
const env: SignerEnv = { BARDCAST_DID: "did:web:bardcast.app", ANTIPHONY_SERVICE_AUTH_KEY: key };
const ask = (body: string, as = env) => SpaceTestSigner.fetch(new Request("https://signer.internal/", { method: "POST", body }), as);

it("signs a call the space test makes, for a minute", async () => {
  const res = await ask(JSON.stringify({ lxm: "dev.antiphony.audio.registerPost" }));
  expect(res.status).toBe(200);
  const claims = JSON.parse(Buffer.from((await res.text()).split(".")[1]!, "base64url").toString()) as { iss: string; lxm: string; iat: number; exp: number };
  expect(claims).toMatchObject({ iss: "did:web:bardcast.app", lxm: "dev.antiphony.audio.registerPost" });
  expect(claims.exp - claims.iat).toBeLessThanOrEqual(60);
});

it("signs nothing else", async () => {
  for (const body of [JSON.stringify({ lxm: "dev.antiphony.audio.deletePost" }), "{}", "null", "not json"]) {
    expect((await ask(body)).status).toBe(403);
  }
  expect((await ask(JSON.stringify({ lxm: "dev.antiphony.audio.registerPost" }), {})).status).toBe(503);
});

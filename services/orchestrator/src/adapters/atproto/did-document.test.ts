import { describe, expect, it } from "vitest";
import { verifySignature } from "@atproto/crypto";
import { MANAGING_APP_SERVICE_ID } from "@bardcast/domain";
import { createApp } from "../../app.js";
import { isApiPath } from "../../worker.js";
import { buildServices } from "../index.js";
import { buildDidDocument, deriveP256PublicKeyMultibase } from "./did-document.js";

const APP_DID = "did:web:bardcast.app" as const;
const ORIGIN = "https://bardcast.app";
const ANTIPHONY_URL = "https://api.antiphony.dev";

async function generateTestP256KeyPair() {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  const b64 = Buffer.from(pkcs8).toString("base64");
  const lines = b64.match(/.{1,64}/g) ?? [];
  const pem = `-----BEGIN PRIVATE KEY-----\n${lines.join("\n")}\n-----END PRIVATE KEY-----`;
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  return { privateKey: pair.privateKey, pem, jwkJson: JSON.stringify(jwk) };
}

describe("did-document", () => {
  it("derives the same valid Multikey publicKeyMultibase from PKCS#8 PEM and JSON JWK", async () => {
    const { privateKey, pem, jwkJson } = await generateTestP256KeyPair();
    const fromPem = await deriveP256PublicKeyMultibase(pem);
    const fromJwk = await deriveP256PublicKeyMultibase(jwkJson);

    expect(fromPem).toBe(fromJwk);
    expect(fromPem.startsWith("zDn")).toBe(true);

    const payload = new TextEncoder().encode("bardcast service-auth check");
    const sig = new Uint8Array(
      await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, privateKey, payload),
    );
    const valid = await verifySignature(`did:key:${fromPem}`, payload, sig, {
      allowMalleableSig: true,
    });
    expect(valid).toBe(true);
  });

  it("builds a DID document with #atproto (or custom kid), #atproto_space_host, and #bardcast_spaces", async () => {
    const { pem } = await generateTestP256KeyPair();
    const doc = await buildDidDocument({
      appDid: APP_DID,
      origin: `${ORIGIN}/`,
      antiphonyBaseUrl: `${ANTIPHONY_URL}/`,
      serviceAuthKey: pem,
    });

    expect(doc["@context"]).toEqual([
      "https://www.w3.org/ns/did/v1",
      "https://w3id.org/security/multikey/v1",
    ]);
    expect(doc.id).toBe(APP_DID);
    expect(doc.verificationMethod).toHaveLength(1);
    expect(doc.verificationMethod[0]).toMatchObject({
      id: `${APP_DID}#atproto`,
      type: "Multikey",
      controller: APP_DID,
    });
    expect(doc.service).toEqual([
      {
        id: "#atproto_space_host",
        type: "AtprotoSpaceHost",
        serviceEndpoint: ANTIPHONY_URL,
      },
      {
        id: `#${MANAGING_APP_SERVICE_ID}`,
        type: "BardcastManagingApp",
        serviceEndpoint: ORIGIN,
      },
    ]);

    const customKid = await buildDidDocument({
      appDid: APP_DID,
      origin: ORIGIN,
      antiphonyBaseUrl: ANTIPHONY_URL,
      serviceAuthKey: pem,
      serviceAuthKid: "#custom_key",
    });
    expect(customKid.verificationMethod[0]?.id).toBe(`${APP_DID}#custom_key`);

    const withoutKey = await buildDidDocument({
      appDid: APP_DID,
      origin: ORIGIN,
      antiphonyBaseUrl: ANTIPHONY_URL,
    });
    expect(withoutKey.verificationMethod).toEqual([]);
  });

  it("serves /.well-known/did.json when configured via buildServices and 404 when unconfigured", async () => {
    const { jwkJson } = await generateTestP256KeyPair();

    const configured = buildServices({
      auth: "stub",
      appBaseUrl: `${ORIGIN}/`,
      orchestratorBaseUrl: ORIGIN,
      antiphonyBaseUrl: ANTIPHONY_URL,
      appDid: APP_DID,
      antiphonyServiceAuthKey: jwkJson,
    });
    const app = createApp(configured);
    const res = await app.request("/.well-known/did.json");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=300");
    const body = (await res.json()) as { id: string; verificationMethod: Array<{ id: string }>; service: Array<{ id: string }> };
    expect(body.id).toBe(APP_DID);
    expect(body.verificationMethod.map((m) => m.id)).toEqual([`${APP_DID}#atproto`]);
    expect(body.service.map((s) => s.id)).toEqual(["#atproto_space_host", `#${MANAGING_APP_SERVICE_ID}`]);

    const unconfigured = buildServices({
      auth: "stub",
      appBaseUrl: `${ORIGIN}/`,
      orchestratorBaseUrl: ORIGIN,
      antiphonyBaseUrl: ANTIPHONY_URL,
    });
    const res404 = await createApp(unconfigured).request("/.well-known/did.json");
    expect(res404.status).toBe(404);
  });

  it("routes /.well-known/did.json through the Worker", () => {
    expect(isApiPath("/.well-known/did.json")).toBe(true);
  });
});

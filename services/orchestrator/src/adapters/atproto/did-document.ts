import { MANAGING_APP_SERVICE_ID } from "@bardcast/domain";
import { P256_JWT_ALG, formatMultikey, p256Plugin } from "@atproto/crypto";

export interface DidVerificationMethod {
  id: string;
  type: "Multikey";
  controller: string;
  publicKeyMultibase: string;
}

export interface DidServiceEntry {
  id: string;
  type: string;
  serviceEndpoint: string;
}

export type DidWebDocument = {
  "@context": string[];
  id: `did:${string}`;
  verificationMethod: DidVerificationMethod[];
  service: DidServiceEntry[];
};

interface EcJwk {
  kty?: string;
  crv?: string;
  x?: string;
  y?: string;
  d?: string;
}

function base64UrlToBytes(input: string): Uint8Array {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function pemToDerBytes(pem: string): Uint8Array {
  const b64 = pem
    .replace(/-----BEGIN [^-]+-----/g, "")
    .replace(/-----END [^-]+-----/g, "")
    .replace(/\s+/g, "");
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function multibaseFromEcJwk(jwk: EcJwk): string {
  if (jwk.kty !== "EC" || jwk.crv !== "P-256" || !jwk.x || !jwk.y) {
    throw new Error("Expected a P-256 EC JWK with x and y coordinates");
  }
  const x = base64UrlToBytes(jwk.x);
  const y = base64UrlToBytes(jwk.y);
  if (x.length !== 32 || y.length !== 32) {
    throw new Error("Invalid P-256 JWK coordinate length");
  }
  const uncompressed = new Uint8Array(65);
  uncompressed[0] = 0x04;
  uncompressed.set(x, 1);
  uncompressed.set(y, 33);
  const compressed = p256Plugin.compressPubkey(uncompressed);
  return formatMultikey(P256_JWT_ALG, compressed);
}

/**
 * Derive the compressed P-256 `publicKeyMultibase` (`zDn...`) from an
 * `ANTIPHONY_SERVICE_AUTH_KEY` secret (either JSON JWK or PKCS#8 PEM).
 *
 * Uses Web Crypto (`crypto.subtle`) so it works identically on Cloudflare
 * Workers and Node without leaking or committing private key material.
 */
export async function deriveP256PublicKeyMultibase(rawPrivateKey: string): Promise<string> {
  return multibaseFromEcJwk(await privateJwk(rawPrivateKey));
}

/** The private key itself, for signing as Bardcast. */
export async function privateKeyBytes(rawPrivateKey: string): Promise<Uint8Array> {
  const { d } = await privateJwk(rawPrivateKey);
  if (!d) throw new Error("Expected a private P-256 EC JWK");
  return base64UrlToBytes(d);
}

async function privateJwk(rawPrivateKey: string): Promise<EcJwk> {
  const trimmed = rawPrivateKey.trim();
  if (trimmed.startsWith("{")) {
    return JSON.parse(trimmed) as EcJwk;
  }

  const der = pemToDerBytes(trimmed);
  // Copy into a fresh ArrayBuffer so Web Crypto accepts it under strict TS lib types.
  const pkcs8 = new ArrayBuffer(der.byteLength);
  new Uint8Array(pkcs8).set(der);
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pkcs8,
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign"],
  );
  return (await crypto.subtle.exportKey("jwk", key)) as EcJwk;
}

export interface BuildDidDocumentInput {
  /** Bardcast's app DID (e.g. `did:web:bardcast.app`). */
  appDid: `did:${string}`;
  /** Bardcast's public origin (e.g. `https://bardcast.app`), for `#bardcast_spaces`. */
  origin: string;
  /** Antiphony base URL (e.g. `https://api.antiphony.dev`), for `#atproto_space_host`. */
  antiphonyBaseUrl: string;
  /** Optional `ANTIPHONY_SERVICE_AUTH_KEY` (PKCS#8 PEM or JWK) to publish `#atproto` (or `serviceAuthKid`). */
  serviceAuthKey?: string | undefined;
  /** Key fragment ID (defaults to `"atproto"`). */
  serviceAuthKid?: string | undefined;
}

/**
 * Build Bardcast's `did:web` document served at `/.well-known/did.json`.
 *
 * Publishes:
 *  - `#atproto` (or `serviceAuthKid`): Multikey P-256 public key for verifying
 *    Antiphony service-auth JWTs signed with `ANTIPHONY_SERVICE_AUTH_KEY`.
 *  - `#atproto_space_host`: Antiphony's service endpoint.
 *  - `#bardcast_spaces`: Bardcast's managing-app endpoint (`com.atproto.managedspace.checkAccess`).
 */
export async function buildDidDocument(input: BuildDidDocumentInput): Promise<DidWebDocument> {
  const kid = (input.serviceAuthKid ?? "atproto").replace(/^#/, "");
  const verificationMethod: DidVerificationMethod[] = [];

  if (input.serviceAuthKey) {
    const publicKeyMultibase = await deriveP256PublicKeyMultibase(input.serviceAuthKey);
    verificationMethod.push({
      id: `${input.appDid}#${kid}`,
      type: "Multikey",
      controller: input.appDid,
      publicKeyMultibase,
    });
  }

  return {
    "@context": [
      "https://www.w3.org/ns/did/v1",
      "https://w3id.org/security/multikey/v1",
    ],
    id: input.appDid,
    verificationMethod,
    service: [
      {
        id: "#atproto_space_host",
        type: "AtprotoSpaceHost",
        serviceEndpoint: input.antiphonyBaseUrl.replace(/\/+$/, ""),
      },
      {
        id: `#${MANAGING_APP_SERVICE_ID}`,
        type: "BardcastManagingApp",
        serviceEndpoint: input.origin.replace(/\/+$/, ""),
      },
    ],
  };
}

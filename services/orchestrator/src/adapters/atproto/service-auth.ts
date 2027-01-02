import { formatDidVerificationMethod, verifySignature } from "@atproto/crypto";
import { type AtprotoDidResolver, createDidResolver } from "@atproto-labs/did-resolver";
import { ServiceAuthError, type ServiceAuthVerifier } from "../../ports/service-auth.js";

/** Looks up the DID document of an account atproto recognises (`did:plc` or `did:web`). */
export type DidLookup = Pick<AtprotoDidResolver, "resolve">;

/**
 * The most a DID document may hold. The resolver stops at 256 KB, which isn't enough: it checks the
 * document with zod 3, and that much of nothing but `{}` takes over a gigabyte to refuse (GHSA-mrhx-c7xc-m3w5).
 * JSON separates entries with commas, so counting them limits the entries. The same limits as signing in
 * (`limitResponse` in @phonicfactory/atproto-cf-auth, which doesn't export it). Real documents are under 2 KB.
 */
const MAX_BYTES = 64 * 1024;
const MAX_COMMAS = 1000;
const COMMA = 0x2c;

/**
 * For hosts a caller names, before we know who they are: a `did:web` issuer's document. HTTPS only, so never
 * `localhost`, and nothing too big to check; the resolver itself refuses redirects and limits time. A Worker's
 * `fetch` can't reach a private network.
 */
export const httpsFetch: typeof fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.protocol !== "https:") throw new TypeError(`${url.origin} is not HTTPS`);
  const res = await fetch(input, init);
  if (!res.body) return res;
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let bytes = 0;
  let commas = 0;
  // Leaving the loop early stops the download.
  for await (const chunk of res.body) {
    bytes += chunk.byteLength;
    if (bytes <= MAX_BYTES) for (const byte of chunk) if (byte === COMMA) commas++;
    if (bytes > MAX_BYTES || commas > MAX_COMMAS) throw new TypeError(`${url.origin} sent too much`);
    chunks.push(chunk);
  }
  return new Response(new Blob(chunks), { status: res.status, statusText: res.statusText, headers: res.headers });
};

/**
 * Verifies atproto service auth, as `@atproto/xrpc-server`'s `verifyJwt` does,
 * without that package (it brings an Express server into a Worker). The order
 * and error names follow it: structure, type, expiry, audience, method, issuer,
 * then the signature against the issuer's `#atproto` key, retried once against
 * a freshly resolved DID document in case the key was just rotated.
 *
 * Unlike `verifyJwt`, a token with no `exp` is refused.
 *
 * `@atproto/crypto` and `@atproto-labs/did-resolver` are pinned exactly to the
 * Spaces alpha Antiphony runs (docs/spaces-beta-readiness.md).
 */
export class AtprotoServiceAuthVerifier implements ServiceAuthVerifier {
  private readonly resolver: DidLookup;
  private readonly now: () => number;

  constructor(opts: { resolver?: DidLookup; now?: () => number } = {}) {
    this.resolver = opts.resolver ?? createDidResolver({ safeFetch: httpsFetch });
    this.now = opts.now ?? Date.now;
  }

  async verify(token: string, expect: { aud: string; lxm: string }): Promise<{ iss: string }> {
    const parts = token.split(".");
    if (parts.length !== 3) throw new ServiceAuthError("poorly formatted jwt", "BadJwt");
    const [h, p, s] = parts as [string, string, string];
    const header = decodeJson(h);
    const payload = decodeJson(p);

    // Service tokens are not access tokens, refresh tokens or DPoP proofs.
    if (header["typ"] === "at+jwt" || header["typ"] === "refresh+jwt" || header["typ"] === "dpop+jwt") {
      throw new ServiceAuthError(`invalid jwt type "${String(header["typ"])}"`, "BadJwtType");
    }
    const alg = header["alg"];
    if (alg !== "ES256" && alg !== "ES256K") throw new ServiceAuthError("unsupported jwt alg", "BadJwt");

    const exp = payload["exp"];
    if (typeof exp !== "number") throw new ServiceAuthError("jwt has no expiry", "BadJwt");
    if (this.now() / 1000 > exp) throw new ServiceAuthError("jwt expired", "JwtExpired");
    if (payload["aud"] !== expect.aud) {
      throw new ServiceAuthError("jwt audience does not match this service", "BadJwtAudience");
    }
    if (payload["lxm"] !== expect.lxm) {
      throw new ServiceAuthError(`bad jwt lexicon method ("lxm"). must match: ${expect.lxm}`, "BadJwtLexiconMethod");
    }
    const iss = payload["iss"];
    // A space host signs as the space's authority: a bare DID, never `did#service`.
    if (typeof iss !== "string" || !/^did:(plc|web):[a-zA-Z0-9._:%-]+$/.test(iss)) {
      throw new ServiceAuthError("jwt iss is not a valid did", "BadJwtIss");
    }

    const msg = new TextEncoder().encode(`${h}.${p}`);
    const sig = base64UrlBytes(s);
    if (await this.signedBy(iss, msg, sig, alg, false)) return { iss };
    if (await this.signedBy(iss, msg, sig, alg, true)) return { iss };
    throw new ServiceAuthError("jwt signature does not match jwt issuer", "BadJwtSignature");
  }

  private async signedBy(iss: string, msg: Uint8Array, sig: Uint8Array, alg: string, fresh: boolean): Promise<boolean> {
    // A DID that doesn't resolve is thrown as is: we couldn't decide.
    const doc = await this.resolver.resolve(iss as `did:plc:${string}` | `did:web:${string}`, fresh ? { noCache: true } : {});
    const method = doc.verificationMethod?.find(
      (m) => typeof m === "object" && (m.id === "#atproto" || m.id === `${iss}#atproto`),
    );
    if (!method || typeof method !== "object" || typeof method.publicKeyMultibase !== "string") {
      throw new ServiceAuthError(`${iss} publishes no #atproto signing key`, "BadJwtSignature");
    }
    try {
      const didKey = formatDidVerificationMethod({ type: method.type, publicKeyMultibase: method.publicKeyMultibase });
      return await verifySignature(didKey, msg, sig, { jwtAlg: alg, allowMalleableSig: true });
    } catch {
      throw new ServiceAuthError("could not verify jwt signature", "BadJwtSignature");
    }
  }
}

function base64UrlBytes(s: string): Uint8Array {
  return new Uint8Array(Buffer.from(s, "base64url"));
}

function decodeJson(s: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(Buffer.from(s, "base64url").toString("utf8"));
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    // fall through
  }
  throw new ServiceAuthError("poorly formatted jwt", "BadJwt");
}

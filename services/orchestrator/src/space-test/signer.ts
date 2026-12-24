import { buildAntiphonyServiceAuthSigner } from "../adapters/antiphony-gateway.js";

/**
 * TODO(bardcast): remove once the space test has been run with Antiphony
 * (docs/spaces-beta-readiness.md, "Trying it on a real account").
 *
 * Signs the space test's calls to Antiphony, so the live Worker's key never
 * leaves it. An entrypoint of its own on the live Worker: no address on the
 * internet leads to it, only another Worker in the same Cloudflare account that
 * names it in a service binding (`wrangler.space-test.jsonc`). It signs only the
 * calls the test makes, each for a minute.
 */
const CALLS = new Set([
  "dev.antiphony.audio.registerPost",
  "dev.antiphony.audio.getRemotePost",
  "dev.antiphony.audio.listRemotePosts",
  "dev.antiphony.audio.unregisterPost",
]);

export interface SignerEnv {
  BARDCAST_DID?: string;
  ANTIPHONY_SERVICE_AUTH_KEY?: string;
  ANTIPHONY_SERVICE_AUTH_KID?: string;
  ANTIPHONY_SERVICE_DID?: string;
}

export const SpaceTestSigner = {
  async fetch(request: Request, env: SignerEnv): Promise<Response> {
    const lxm = ((await request.json().catch(() => null)) as { lxm?: unknown } | null)?.lxm;
    if (typeof lxm !== "string" || !CALLS.has(lxm)) return new Response("Not a call the space test makes", { status: 403 });
    const sign = buildAntiphonyServiceAuthSigner({
      appDid: env.BARDCAST_DID as `did:${string}` | undefined,
      serviceAuthKey: env.ANTIPHONY_SERVICE_AUTH_KEY,
      serviceAuthKid: env.ANTIPHONY_SERVICE_AUTH_KID,
      antiphonyServiceDid: env.ANTIPHONY_SERVICE_DID,
    });
    if (!sign) return new Response("No key to sign with", { status: 503 });
    return new Response(await sign({ kind: "xrpc", lxm }));
  },
};

import { P256Keypair, verifySignature } from "@atproto/crypto";
import { describe, expect, it } from "vitest";
import { AtprotoCampaignSpaces } from "./campaign-space.js";
import { CAMPAIGN_HOST_SCOPE, PLAYER_SPACE_SCOPE, PRIVATE_HOST_SCOPE } from "./scopes.js";

const DM = "did:plc:dm";
const APP = "did:web:bardcast.app";
const BOUNCER = "did:web:bouncer.example#bouncer";
const SPACE = `at:space/${DM}/app.bardcast.space.campaign/campaign.1a2b`;

async function spaces(opts: { scope?: string; answer?: Response; signedIn?: boolean } = {}) {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const asked: { path: string; body: unknown }[] = [];
  const session = {
    getTokenInfo: async () => ({ scope: opts.scope ?? `atproto ${CAMPAIGN_HOST_SCOPE}` }),
    fetchHandler: async (path: string, init: RequestInit = {}) => {
      asked.push({ path, body: JSON.parse(String(init.body)) });
      return opts.answer ?? Response.json({ space: SPACE });
    },
  };
  const made = new AtprotoCampaignSpaces({ restoreSession: async () => (opts.signedIn === false ? null : session), appDid: APP, managingApp: BOUNCER, appKey: JSON.stringify(jwk) });
  const key = await P256Keypair.import(new Uint8Array(Buffer.from(jwk.d!, "base64url")));
  return { made, asked, key };
}
const campaign = { dm: DM, campaignId: "campaign.1a2b" };

describe("a campaign's space in its DM's account", () => {
  it("is keyed by the campaign, and has its managing app say who may come in", async () => {
    const { made, asked } = await spaces();
    expect(await made.open(campaign)).toBe(SPACE);
    expect(asked).toEqual([
      {
        path: "/xrpc/com.atproto.space.createSpace",
        body: {
          spaceType: "app.bardcast.space.campaign",
          skey: "campaign.1a2b",
          policy: { $type: "com.atproto.managedspace.policy", managingApp: BOUNCER },
        },
      },
    ]);
  });

  it("has a private one beside it for each player, once the DM has agreed to those", async () => {
    const player = "did:plc:wren";
    const { made, asked } = await spaces({ scope: `atproto ${PRIVATE_HOST_SCOPE}`, answer: Response.json({}) });
    const space = await made.open({ ...campaign, player });
    expect(asked[0]!.body).toMatchObject({ spaceType: "app.bardcast.space.whisper", policy: { managingApp: BOUNCER } });
    // It can't say whose it is, or be worked out.
    const { skey } = asked[0]!.body as { skey: string };
    expect(space).toBe(`at:space/${DM}/app.bardcast.space.whisper/${skey}`);
    expect(skey).toMatch(/^[0-9a-f-]{36}$/);
    const before = await spaces();
    expect(await before.made.open({ ...campaign, player })).toBeNull();
    expect(before.asked).toEqual([]);
  });

  it("is found again if it was made already", async () => {
    const { made } = await spaces({ answer: Response.json({ error: "SpaceAlreadyExists" }, { status: 400 }) });
    expect(await made.open(campaign)).toBe(SPACE);
  });

  it("isn't tried for a DM who hasn't said yes, or has signed out", async () => {
    for (const opts of [{ scope: `atproto ${PLAYER_SPACE_SCOPE}` }, { signedIn: false }]) {
      const { made, asked } = await spaces(opts);
      expect(await made.open(campaign)).toBeNull();
      expect(asked).toEqual([]);
    }
  });

  it("lets Bardcast in on a pass it signs itself, for that space's owner, new each time", async () => {
    const { made, key } = await spaces();
    const pass = await made.pass(SPACE);
    const [header, claims, sig] = pass.split(".") as [string, string, string];
    const part = (s: string) => JSON.parse(Buffer.from(s, "base64url").toString()) as Record<string, unknown>;
    expect(part(header)).toEqual({ alg: "ES256", typ: "atproto-space-delegation+jwt", kid: "#atproto" });
    expect(part(claims)).toMatchObject({ iss: APP, sub: SPACE, aud: `${DM}#atproto_pds` });
    expect(Number(part(claims)["exp"]) - Number(part(claims)["iat"])).toBe(60);
    expect(await verifySignature(key.did(), Buffer.from(`${header}.${claims}`), Buffer.from(sig, "base64url"))).toBe(true);
    expect(await made.pass(SPACE)).not.toBe(pass);
  });
});

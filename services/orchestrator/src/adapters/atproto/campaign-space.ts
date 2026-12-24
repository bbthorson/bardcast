import { P256Keypair } from "@atproto/crypto";
import { createDelegationToken, spaceHostAud } from "@atproto/space";
import { managingAppRef, parseSpaceUri, spaceUri, SpaceTypes } from "@bardcast/domain";
import { grantsScope } from "@bbthorson/atproto-cf-auth/spaces";
import type { CampaignSpaces } from "../../ports/campaign-space.js";
import { privateKeyBytes } from "./did-document.js";
import { callPds, jsonBody, type SpaceSession } from "./player-space.js";
import { CAMPAIGN_HOST_SCOPE } from "./scopes.js";

/** Campaigns' spaces on their DMs' PDSes (docs/campaign-recordings.md). */
export class AtprotoCampaignSpaces implements CampaignSpaces {
  private key: Promise<P256Keypair> | undefined;

  constructor(
    private readonly config: {
      restoreSession: (did: string) => Promise<SpaceSession | null>;
      appDid: `did:${string}`;
      /** The private half of `#atproto` in Bardcast's DID document (`ANTIPHONY_SERVICE_AUTH_KEY`). */
      appKey: string;
    },
  ) {}

  async open({ dm, campaignId }: { dm: string; campaignId: string }): Promise<string | null> {
    const session = await this.config.restoreSession(dm);
    if (!session || !grantsScope((await session.getTokenInfo()).scope, CAMPAIGN_HOST_SCOPE, dm)) return null;
    // Keyed by the campaign, so checkAccess can tell whose party to look at.
    const made = await callPds<{ space?: string }>(
      session,
      "/xrpc/com.atproto.space.createSpace",
      jsonBody({
        spaceType: SpaceTypes.campaign,
        skey: campaignId,
        policy: { $type: "com.atproto.managedspace.policy", managingApp: managingAppRef(this.config.appDid) },
      }),
      ["SpaceAlreadyExists"],
    );
    return made.space ?? spaceUri({ authority: dm, type: SpaceTypes.campaign, key: campaignId });
  }

  async pass(space: string): Promise<string> {
    const owner = parseSpaceUri(space)?.authority;
    if (!owner) throw new Error("not a space");
    this.key ??= privateKeyBytes(this.config.appKey).then((bytes) => P256Keypair.import(bytes));
    type Claims = Parameters<typeof createDelegationToken>[0];
    return createDelegationToken({
      iss: this.config.appDid as Claims["iss"],
      sub: space as Claims["sub"],
      aud: spaceHostAud(owner as Claims["iss"]),
      keypair: await this.key,
    });
  }
}

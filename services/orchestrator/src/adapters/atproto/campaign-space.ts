import { P256Keypair } from "@atproto/crypto";
import { createDelegationToken, spaceHostAud } from "@atproto/space";
import { campaignSpace, parseSpaceUri, spaceUri, whisperSpace } from "@bardcast/domain";
import { grantsScope } from "@phonicfactory/atproto-cf-auth/spaces";
import type { CampaignSpaces } from "../../ports/campaign-space.js";
import { privateKeyBytes } from "./did-document.js";
import { callPds, jsonBody, type SpaceSession } from "./player-space.js";
import { CAMPAIGN_HOST_SCOPE, PRIVATE_HOST_SCOPE } from "./scopes.js";

/** Campaigns' spaces on their DMs' PDSes (docs/campaign-recordings.md). */
export class AtprotoCampaignSpaces implements CampaignSpaces {
  private key: Promise<P256Keypair> | undefined;

  constructor(
    private readonly config: {
      restoreSession: (did: string) => Promise<SpaceSession | null>;
      appDid: `did:${string}`;
      /** Who the DM's PDS asks about each space made here: Bouncer, or Bardcast itself. A `did#serviceId`. */
      managingApp: string;
      /** The private half of `#atproto` in Bardcast's DID document (`ANTIPHONY_SERVICE_AUTH_KEY`). */
      appKey: string;
    },
  ) {}

  async open({ dm, campaignId, player }: { dm: string; campaignId: string; player?: string }): Promise<string | null> {
    const session = await this.config.restoreSession(dm);
    if (!session || !grantsScope((await session.getTokenInfo()).scope, player ? PRIVATE_HOST_SCOPE : CAMPAIGN_HOST_SCOPE, dm)) return null;
    // Keyed by the campaign, and the player, so checkAccess can tell who to let in.
    const { type, skey } = player ? whisperSpace(campaignId, player as `did:${string}`) : campaignSpace(campaignId);
    const made = await callPds<{ space?: string }>(
      session,
      "/xrpc/com.atproto.space.createSpace",
      jsonBody({
        spaceType: type,
        skey,
        policy: { $type: "com.atproto.managedspace.policy", managingApp: this.config.managingApp },
      }),
      ["SpaceAlreadyExists"],
    );
    return made.space ?? spaceUri({ authority: dm, type, key: skey });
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

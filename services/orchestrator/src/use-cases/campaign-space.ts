import type { Campaign } from "@bardcast/domain";
import type { AntiphonyReply } from "../ports/antiphony-gateway.js";
import type { CoreServices } from "../ports/index.js";
import { reportFailure } from "./failures.js";
import { needsSignIn, readFromAccount, saveInAccount } from "./own-space.js";

/**
 * What players say in a campaign is saved in their own accounts, in the
 * campaign's space, which the DM's account owns (docs/campaign-recordings.md).
 * Only the DM and Bardcast may read that space, so one holds everything:
 * answers the party hears, answers only the DM does, and secrets. Who hears
 * what is Bardcast's to say (prompt-answers.ts, secrets.ts).
 */

/** A recorded answer, wherever it's kept. */
export type Reply = Omit<AntiphonyReply, "promptUri">;

/**
 * Give the campaign its space, if the DM's account can have one. Best effort,
 * whenever the DM is here anyway: until it has one, answers stay with Antiphony.
 */
export async function openCampaignSpace(svc: CoreServices, campaignId: string): Promise<void> {
  if (!svc.campaignSpaces) return;
  const campaign = await svc.store.getCampaign(campaignId);
  // A table with a group of its own isn't moved to one person's account.
  if (!campaign || campaign.space || campaign.groupDid) return;
  try {
    const space = await svc.campaignSpaces.open({ dm: campaign.dm, campaignId });
    // Read again: someone may have joined meanwhile.
    const now = space && (await svc.store.getCampaign(campaignId));
    if (now) await svc.store.putCampaign(campaignId, { ...now, space });
  } catch (err) {
    if (!needsSignIn(err)) await reportFailure(svc, "recording", campaignId, err);
  }
}

/**
 * Save an answer, or without `promptUri` a secret, in the player's account.
 * Undefined if it can't be: the caller then keeps it with Antiphony. The caller
 * has checked that they're in the campaign, and may answer this.
 */
export async function keepInCampaign(
  svc: CoreServices,
  input: { campaignId: string; campaign: Campaign; did: string; audio: Blob; title: string; text?: string; promptUri?: string },
): Promise<string | undefined> {
  const { campaignId, campaign, promptUri, ...recording } = input;
  const { campaignSpaces } = svc;
  if (!campaignSpaces || !campaign.space) return undefined;
  return saveInAccount(svc, { ...recording, campaignSpace: campaign.space }, {
    pass: (space) => campaignSpaces.pass(space),
    keep: ({ uri, cid }) => svc.store.putKeptAnswer(campaignId, promptUri, { uri, cid, player: recording.did, createdAt: svc.clock().toISOString() }),
  });
}

/** The answers to a question, or without one the secrets, that are in the players' own accounts. */
export async function keptReplies(svc: CoreServices, campaignId: string, promptUri?: string): Promise<Reply[]> {
  const kept = await svc.store.listKeptAnswers(campaignId, promptUri);
  const replies = await Promise.all(
    kept.map(async ({ uri, cid, player, createdAt }): Promise<Reply[]> => {
      const has = await readFromAccount(svc, uri);
      if (has) return [{ uri, cid, author: player, authorDid: player, createdAt, transcription: "pending", ...has }];
      // The player deleted it from their account, so it's gone from the campaign too.
      await svc.store.deleteKeptAnswer(uri);
      return [];
    }),
  );
  return replies.flat();
}

/** Every answer to a question the whole party may hear, wherever it's kept. */
export async function repliesTo(svc: CoreServices, campaignId: string, promptUri: string): Promise<Reply[]> {
  return (await Promise.all([svc.antiphony.listReplies(promptUri), keptReplies(svc, campaignId, promptUri)])).flat();
}

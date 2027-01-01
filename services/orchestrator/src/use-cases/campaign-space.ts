import { parseSpaceRecordUri, spaceOfRecordUri, SpaceTypes, type Campaign, type HeardBy, type StrongRef } from "@bardcast/domain";
import type { AntiphonyReply } from "../ports/antiphony-gateway.js";
import type { CoreServices } from "../ports/index.js";
import { accessChanged } from "./access-changes.js";
import { reportFailure } from "./failures.js";
import { needsSignIn, readFromAccount, saveInAccount } from "./own-space.js";

/**
 * What's said in a campaign is saved in its speaker's own account, in a space
 * the DM's account owns (docs/play.md, "Spaces"). A space is who may hear
 * something: the campaign's holds only what the whole table may, and what's
 * between one player and the DM goes in that player's private one. The party
 * hears through Bardcast (prompt-answers.ts, secrets.ts).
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
    if (now) {
      await svc.store.putCampaign(campaignId, { ...now, space });
      await accessChanged(svc, campaignId);
    }
  } catch (err) {
    if (!needsSignIn(err)) await reportFailure(svc, "recording", campaignId, err);
  }
}

/**
 * A player's private space with their DM, made the first time it's needed.
 * Undefined if the DM's account can't have one yet: what's said is then kept in
 * their whisper space at Antiphony, and never in the campaign's.
 */
export async function privateSpace(svc: CoreServices, input: { campaignId: string; campaign: Campaign; did: string }): Promise<string | undefined> {
  const { campaignId, campaign, did } = input;
  if (!svc.campaignSpaces || campaign.groupDid) return undefined;
  const has = await svc.store.getPrivateSpace(campaignId, did);
  if (has) return has;
  try {
    const space = await svc.campaignSpaces.open({ dm: campaign.dm, campaignId, player: did });
    if (!space) return undefined;
    // Two first uses at once would each make one: the store keeps one, and both use it. The other stays empty.
    const kept = await svc.store.claimPrivateSpace(campaignId, did, space);
    await accessChanged(svc, campaignId);
    return kept;
  } catch (err) {
    if (!needsSignIn(err)) await reportFailure(svc, "recording", campaignId, err);
    return undefined;
  }
}

/**
 * Save an answer, or without `promptUri` a secret, in the player's account, in
 * the space for whoever may hear it. Undefined if it can't be: the caller then
 * keeps it with Antiphony. The caller has checked that they're in the campaign,
 * and may answer this.
 */
export async function keepInCampaign(
  svc: CoreServices,
  input: { campaignId: string; campaign: Campaign; heardBy: HeardBy; did: string; audio: Blob; title: string; text?: string; promptUri?: string; answers?: StrongRef },
): Promise<string | undefined> {
  const { campaignId, campaign, heardBy, promptUri, ...recording } = input;
  const { campaignSpaces } = svc;
  const space = heardBy === "party" ? campaign.space : await privateSpace(svc, input);
  if (!campaignSpaces || !space) return undefined;
  return saveInAccount(svc, { ...recording, space }, {
    pass: (into) => campaignSpaces.pass(into),
    keep: ({ uri, cid }) => svc.store.putKeptAnswer(campaignId, promptUri, { uri, cid, player: recording.did, createdAt: svc.clock().toISOString() }),
  });
}

/**
 * The answers to a question, or without one the secrets, that are in the
 * players' own accounts. `from` is who the caller may hear, and `open` says the
 * whole table is listening. Nothing else is even looked up, and a recording
 * from a private space never goes to the table, whatever the list says. Nor does
 * one from a private space we can't tell the owner of.
 */
export async function keptReplies(
  svc: CoreServices,
  input: { campaignId: string; promptUri?: string } & ({ open: true; from?: string[] } | { open: boolean; from: string[] }),
): Promise<Reply[]> {
  const { campaignId, promptUri, open, from } = input;
  const [answers, alone] = await Promise.all([svc.store.listKeptAnswers(campaignId, promptUri), open ? [] : svc.store.listPrivateSpaces(campaignId)]);
  const kept = answers.filter(({ uri, player }) => {
    if (from && !from.includes(player)) return false;
    if (parseSpaceRecordUri(uri)?.type !== SpaceTypes.whisper) return true;
    return alone.some(({ did, space }) => did === player && space === spaceOfRecordUri(uri));
  });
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

import type { Campaign, LeavingPreview } from "@bardcast/domain";
import type { CoreServices } from "../ports/index.js";
import { accessChanged } from "./access-changes.js";
import { changeCampaign } from "./campaign.js";
import { chatFor } from "./chats.js";
import { closeSeat } from "./actions.js";
import { reportFailure } from "./failures.js";
import { forgetRecordings } from "./forgetting.js";
import { forgetMomentsFor } from "./places.js";
import { seatOf } from "./seats.js";
import { campaignEvenIfDeleted } from "./space-access.js";
import { deleteFromAccount, saidBy } from "./said.js";
import { letGo } from "./talk.js";

/**
 * Leaving a campaign, or being taken out of one by its DM
 * (docs/campaign-recordings.md, "Decision 2"). It's their voice, so the table
 * stops hearing it: what they said goes from the chat and from Antiphony, and no
 * later chapter uses it. What's in their own account stays there unless they
 * choose otherwise. Chapters already told stay, and so does their character,
 * which was never the campaign's.
 */

export class LeavingError extends Error {
  constructor(
    readonly code: "not_found" | "conflict",
    message: string,
  ) {
    super(message);
    this.name = "LeavingError";
  }
}

const NOT_THERE = "They're not in this campaign.";

function check(campaign: Campaign, did: string): void {
  if (did === campaign.dm) throw new LeavingError("conflict", "The DM can't leave their own campaign.");
  if (!campaign.party.includes(`at://${did}` as never)) throw new LeavingError("not_found", NOT_THERE);
}

/** What would go if they left, to say so before they do. */
export async function previewLeaving(svc: CoreServices, input: { campaignId: string; campaign: Campaign; did: string }): Promise<LeavingPreview> {
  check(input.campaign, input.did);
  const { inAccount, onlyHere, unsure } = await saidBy(svc, { ...input, dids: [input.did] });
  return { inAccount: inAccount.length, onlyHere: onlyHere.length, ...(unsure ? { unsure } : {}) };
}

/**
 * Take a player out of the campaign, deleted or not. `by` is who decided: themselves,
 * the DM, or an admin taking them out of the whole chat (use-cases/people.ts). They
 * stay in the chat, and only somebody the DM took out can't come back by themselves.
 * Only the player can have what's in their own account deleted too.
 */
export async function leaveCampaign(
  svc: CoreServices,
  input: { campaignId: string; did: `did:${string}`; by: "player" | "dm" | "admin"; deleteRecordings?: boolean },
): Promise<void> {
  const { campaignId, did, by } = input;
  const found = await campaignEvenIfDeleted(svc, campaignId);
  if (!found) throw new LeavingError("not_found", "That campaign isn't there any more.");
  const { campaign, deleted } = found;
  check(campaign, did);
  // While there's still a list of them.
  const said = await saidBy(svc, { campaignId, campaign, dids: [did] });

  if (by === "player" && input.deleteRecordings) {
    // They haven't left yet, so they can try again: afterwards nobody would know what to delete.
    await deleteFromAccount(svc, did, said.inAccount, "Or leave and keep them.");
  }

  // Before they'd chosen a character, a player was keyed by their DID.
  const seated = await seatOf(svc, campaignId, did);
  const id = seated?.characterId ?? did;
  const seat = seated?.seat ?? (await svc.store.getSeat(campaignId, did));
  await forgetMomentsFor(svc, campaignId, { id, player: did });
  // If it's from before there were chats, one made later wouldn't have them in it.
  await chatFor(svc, campaignId, campaign);
  // From here nobody at the table can hear them, whatever goes wrong below.
  await changeCampaign(svc, campaignId, (now) => ({
    ...now,
    party: now.party.filter((uri) => uri !== `at://${did}`),
    ...(by === "dm" ? { removed: [...new Set([...(now.removed ?? []), did])] } : {}),
  }));
  await accessChanged(svc, campaignId);
  if (seat) await closeSeat(svc, campaignId, id);
  for (const note of await svc.store.listTalk(campaignId)) if (note.player === did && !note.gone) await letGo(svc, campaignId, note);
  for (const uri of said.inAccount) await svc.store.deleteKeptAnswer(uri);

  // Nothing plays what Antiphony has any more, its copies included.
  await forgetRecordings(svc, [...said.inAccount.map((uri) => ({ uri, onlyCopy: false })), ...said.onlyHere.map((uri) => ({ uri, onlyCopy: true }))]);

  // Nobody has a deleted one to go back to, and a road has no DM to tell.
  if (deleted || campaign.road) return;
  // They've left, whether or not anyone's phone rings.
  try {
    const name = (seated?.profile ?? (await svc.store.getCharacter(did)))?.displayName;
    await svc.engagement.notify({
      about: by === "dm" ? "removed" : "left",
      ref: `left.${campaignId}.${did}`,
      campaignTitle: campaign.title,
      ...(name ? { title: name } : {}),
      url: by === "dm" ? "/campaigns" : `/dm?campaign=${encodeURIComponent(campaignId)}`,
      audience: [by === "dm" ? did : (campaign.dm as `did:${string}`)],
    });
  } catch (err) {
    await reportFailure(svc, "alerts", campaignId, err);
  }
}

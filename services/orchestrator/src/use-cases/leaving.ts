import type { Campaign, LeavingPreview } from "@bardcast/domain";
import type { CoreServices } from "../ports/index.js";
import { accessChanged } from "./access-changes.js";
import { leaveChatOf } from "./chats.js";
import { closeSeat } from "./actions.js";
import { reportFailure } from "./failures.js";
import { forgetRecordings } from "./forgetting.js";
import { forgetMomentsFor } from "./places.js";
import { partyOf } from "./seats.js";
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
 * Take a player out of the campaign. `by` is who decided: themselves, or the DM.
 * Only the player can have what's in their own account deleted too.
 */
export async function leaveCampaign(
  svc: CoreServices,
  input: { campaignId: string; did: `did:${string}`; by: "player" | "dm"; deleteRecordings?: boolean },
): Promise<void> {
  const { campaignId, did, by } = input;
  const campaign = await svc.store.getCampaign(campaignId);
  if (!campaign) throw new LeavingError("not_found", "That campaign isn't there any more.");
  check(campaign, did);
  // While there's still a list of them.
  const said = await saidBy(svc, { campaignId, campaign, dids: [did] });

  if (by === "player" && input.deleteRecordings) {
    // They haven't left yet, so they can try again: afterwards nobody would know what to delete.
    await deleteFromAccount(svc, did, said.inAccount, "Or leave and keep them.");
  }

  const member = (await partyOf(svc, campaignId)).find((m) => m.player === did);
  // Any link they still have would let them straight back in.
  if (by === "dm") await svc.store.deleteInvites(campaignId);
  if (member) await forgetMomentsFor(svc, campaignId, member);
  await leaveChatOf(svc, { campaignId, campaign, did });
  // From here nobody at the table can hear them, whatever goes wrong below.
  const now = (await svc.store.getCampaign(campaignId)) ?? campaign;
  await svc.store.putCampaign(campaignId, { ...now, party: now.party.filter((uri) => uri !== `at://${did}`) });
  await accessChanged(svc, campaignId);
  if (member?.seat) await closeSeat(svc, campaignId, member.id);
  for (const note of await svc.store.listTalk(campaignId)) if (note.player === did && !note.gone) await letGo(svc, campaignId, note);
  for (const uri of said.inAccount) await svc.store.deleteKeptAnswer(uri);

  // Nothing plays what Antiphony has any more, its copies included.
  await forgetRecordings(svc, [...said.inAccount.map((uri) => ({ uri, onlyCopy: false })), ...said.onlyHere.map((uri) => ({ uri, onlyCopy: true }))]);

  // They've left, whether or not anyone's phone rings.
  try {
    const name = member?.profile?.displayName;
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

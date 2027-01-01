import type { Campaign } from "@bardcast/domain";
import type { CoreServices } from "../ports/index.js";
import { chatFor, chatRole } from "./chats.js";

/**
 * An invite is to a chat, and only its admins can make one (docs/chats.md). While
 * every chat has the one campaign, whoever uses it joins that too. Invites from
 * before chats were to a campaign, and work until they run out.
 */

const LASTS_MS = 14 * 24 * 60 * 60 * 1000;

/** 64-bit random uppercase hex (16 chars). */
function newCode(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

/** A new invite to the chat this campaign is in. Null if `did` isn't one of its admins. */
export async function makeInvite(svc: CoreServices, input: { campaignId: string; campaign: Campaign; did: string }): Promise<string | null> {
  const chatId = await chatFor(svc, input.campaignId, input.campaign);
  const chat = await svc.store.getChat(chatId);
  if (!chat || chatRole(chat, input.did) !== "admin") return null;
  const code = newCode();
  await svc.store.createInvite({ code, chatId, createdBy: input.did, createdAt: svc.clock().toISOString() });
  return code;
}

/** What an invite lets somebody into, as they typed it. Null if it's unknown, has run out, or its campaign is deleted. */
export async function openInvite(svc: CoreServices, code: string): Promise<{ campaignId: string; campaign: Campaign } | null> {
  const invite = await svc.store.getInvite(code.trim().toUpperCase());
  if (!invite || svc.clock().getTime() - Date.parse(invite.createdAt) > LASTS_MS) return null;
  const campaigns = "campaignId" in invite ? [invite.campaignId] : ((await svc.store.getChat(invite.chatId))?.campaigns ?? []);
  // TODO(bardcast): with none running, or several, join the chat and choose there (docs/chats.md, step 3).
  for (const campaignId of campaigns) {
    const campaign = await svc.store.getCampaign(campaignId);
    if (campaign) return { campaignId, campaign };
  }
  return null;
}

/** Somebody's been taken out of this campaign. Any link they still have would let them straight back in. */
export async function cancelInvites(svc: CoreServices, campaignId: string, campaign: Campaign): Promise<void> {
  await svc.store.deleteInvites(await chatFor(svc, campaignId, campaign));
}

import type { LeavingPreview } from "@bardcast/domain";
import type { ChatWithCampaigns, CoreServices } from "../ports/index.js";
import { changeCampaign, endCampaign } from "./campaign.js";
import { campaignsIn, chatRole, inChat, PeopleError } from "./chats.js";
import { reportFailure } from "./failures.js";
import { forgetFire, forgetLine } from "./fire.js";
import { forgetRoad, leaveRoad, roadIn } from "./road.js";
import { leaveCampaign, previewLeaving } from "./leaving.js";

/**
 * Who's in a chat (docs/chats.md, "Leaving"). Leaving it leaves every campaign in
 * it, as use-cases/leaving.ts does for one. An admin can take anyone out, which
 * does the same. There's always an admin while there's anybody.
 */

const NOT_THERE = "That group isn't there, or you're not in it.";

/** A chat they're in. Nobody else is told there is one. */
export async function chatWith(svc: CoreServices, chatId: string, did: string, opts: { admin?: boolean } = {}): Promise<ChatWithCampaigns> {
  const chat = await svc.store.getChat(chatId);
  const role = chat && chatRole(chat, did);
  if (!role) throw new PeopleError("not_found", NOT_THERE);
  if (opts.admin && role !== "admin") throw new PeopleError("forbidden", "Only the group's admin can do that.");
  return chat;
}

export async function renameChat(svc: CoreServices, input: { chatId: string; by: string; name: string }): Promise<void> {
  await chatWith(svc, input.chatId, input.by, { admin: true });
  await svc.store.renameChat(input.chatId, input.name);
  const road = await roadIn(svc, input.chatId);
  if (road) await changeCampaign(svc, road.id, (now) => ({ ...now, title: input.name }));
}

const otherAdmins = (chat: ChatWithCampaigns, did: string) => chat.members.some((m) => m.admin && m.did !== did);

export async function setAdmin(svc: CoreServices, input: { chatId: string; by: string; did: string; admin: boolean }): Promise<void> {
  const { chatId, by, did, admin } = input;
  await inChat(svc, chatId, async () => {
    const chat = await chatWith(svc, chatId, by, { admin: true });
    if (!chatRole(chat, did)) throw new PeopleError("not_found", "They're not in this group.");
    if (!admin && !otherAdmins(chat, did)) throw new PeopleError("conflict", "A group needs an admin. Choose another first.");
    await svc.store.setChatAdmin(chatId, did, admin);
  });
}

/** Where they stand in the chat's campaigns: the ones they play in, and the ones they run that are still going. */
async function placesIn(svc: CoreServices, chat: ChatWithCampaigns, did: string) {
  const all = await campaignsIn(svc, chat);
  return {
    plays: all.filter((c) => c.campaign.dm !== did && c.campaign.party.includes(`at://${did}` as never)),
    runs: all.filter((c) => c.campaign.dm === did && !c.campaign.endedAt),
  };
}

/** Why they can't leave yet, if they can't. */
function checkMayLeave(chat: ChatWithCampaigns, did: string): void {
  if (chat.members.length > 1 && !otherAdmins(chat, did)) throw new PeopleError("conflict", "You're the only admin. Make somebody else one before you leave.");
}

/** Who's going, and whether whoever asked may say so. */
async function going(svc: CoreServices, input: { chatId: string; by: string; did: string }): Promise<ChatWithCampaigns> {
  const chat = await chatWith(svc, input.chatId, input.by, { admin: input.by !== input.did });
  if (!chatRole(chat, input.did)) throw new PeopleError("not_found", "They're not in this group.");
  return chat;
}

/** What they've said in all of its campaigns and on its road, counted, before they go. */
export async function previewLeavingChat(svc: CoreServices, input: { chatId: string; by: string; did: string }): Promise<LeavingPreview> {
  const { plays } = await placesIn(svc, await going(svc, input), input.did);
  const road = await roadIn(svc, input.chatId);
  if (road?.campaign.party.includes(`at://${input.did}` as never)) plays.push(road);
  const each = await Promise.all(plays.map(({ id, campaign }) => previewLeaving(svc, { campaignId: id, campaign, did: input.did })));
  const sum = (of: "inAccount" | "onlyHere") => each.reduce((n, p) => n + p[of], 0);
  return { inAccount: sum("inAccount"), onlyHere: sum("onlyHere"), ...(each.some((p) => p.unsure) ? { unsure: true } : {}) };
}

/**
 * Leave a chat, or as its admin take somebody out. If it stops partway they're
 * still in it, and trying again carries on.
 */
export async function leaveChat(svc: CoreServices, input: { chatId: string; by: string; did: `did:${string}`; deleteRecordings?: boolean }): Promise<void> {
  const { chatId, did } = input;
  const byThemselves = input.by === did;
  const chat = await going(svc, input);
  const { plays, runs } = await placesIn(svc, chat, did);
  if (byThemselves) {
    // TODO(bardcast): hand it to another DM instead (docs/chats.md, step 5).
    if (runs[0]) throw new PeopleError("conflict", `You're the DM of ${runs[0].campaign.title}. End it or delete it before you leave.`);
    checkMayLeave(chat, did);
  } else {
    // Any link they still have would let them straight back in.
    await svc.store.deleteInvites(chatId);
    for (const { id } of runs) await endCampaign(svc, id);
  }
  for (const { id } of plays) await leaveCampaign(svc, { campaignId: id, did, by: byThemselves ? "player" : "admin", deleteRecordings: byThemselves && input.deleteRecordings === true });

  await inChat(svc, chatId, async () => {
    const now = await svc.store.getChat(chatId);
    if (!now || !chatRole(now, did)) return;
    if (byThemselves) checkMayLeave(now, did);
    const still = await placesIn(svc, now, did);
    if (still.plays.length + still.runs.length > 0) throw new PeopleError("conflict", "A campaign was joined or started meanwhile. Try again.");
    await leaveRoad(svc, { chatId, did, by: byThemselves ? "player" : "admin" });
    await forgetLine(svc, now, did);
    await svc.store.deleteChatMember(chatId, did);
    if (now.members.length > 1) return;
    // Nobody's left. Campaigns they ended stay theirs to hear, and the chat goes with the last of those.
    if (await hasCampaigns(svc, now)) {
      await svc.store.deleteInvites(chatId);
      await forgetRoad(svc, chatId);
    } else await deleteWithFire(svc, now);
  });
  if (byThemselves) return;
  try {
    await svc.engagement.notify({ about: "out", ref: `out.${chatId}`, campaignTitle: chat.name, url: "/campaigns", audience: [did] });
  } catch (err) {
    await reportFailure(svc, "alerts", chatId, err);
  }
}

/** Deleted ones count: they can still be brought back. */
async function hasCampaigns(svc: CoreServices, chat: ChatWithCampaigns): Promise<boolean> {
  const there = await Promise.all(chat.campaigns.map(async (id) => (await svc.store.getCampaign(id)) ?? (await svc.store.getDeletedCampaign(id))));
  return there.some((found) => found && !("campaign" in found ? found.campaign : found).road);
}

/** Delete a chat with nothing in it. */
export async function deleteChat(svc: CoreServices, input: { chatId: string; by: string }): Promise<void> {
  const { chatId, by } = input;
  await inChat(svc, chatId, async () => {
    if (await hasCampaigns(svc, await chatWith(svc, chatId, by, { admin: true }))) {
      throw new PeopleError("conflict", "There are still campaigns in this group. They have to be gone for good first, which takes a week once they're deleted.");
    }
    await deleteWithFire(svc, await chatWith(svc, chatId, by, { admin: true }));
  });
}

/** Its rows say what there is at Antiphony to delete, so that's written down first. */
async function deleteWithFire(svc: CoreServices, chat: ChatWithCampaigns): Promise<void> {
  await forgetFire(svc, chat);
  // What's on its road takes a while to delete, and the last of the group goes with that (use-cases/delete-for-good.ts).
  if (!(await forgetRoad(svc, chat.id))) return svc.store.deleteChat(chat.id);
  await svc.store.deleteInvites(chat.id);
  for (const { did } of chat.members) await svc.store.deleteChatMember(chat.id, did);
}

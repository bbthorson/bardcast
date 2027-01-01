import type { Campaign, ChatSummary } from "@bardcast/domain";
import type { Chat, CoreServices } from "../ports/index.js";
import { reportFailure } from "./failures.js";
import { seatOf } from "./seats.js";

/**
 * A chat is the people, and its campaigns are what they play (docs/chats.md).
 * For now every campaign has a chat of its own, with the same people in it, and
 * no screen shows one. Who may see or do anything in a campaign is still
 * `campaignRole`'s to say: being in its chat, or its admin, adds nothing.
 */

/** Who somebody is in a chat: one of its admins, a member, or nobody. */
export function chatRole(chat: Chat, did: string): "admin" | "member" | null {
  const member = chat.members.find((m) => m.did === did);
  return member ? (member.admin ? "admin" : "member") : null;
}

/** Campaigns from before there were chats, in one run. */
const AT_ONCE = 50;

/** From the campaign's own id, so two that start it at once start the same one. */
const chatIdFor = (campaignId: string) => `chat.${campaignId.replace(/^campaign\./, "")}`;

/** The chat a campaign is in, started now if it's from before there were any. The campaign may be a deleted one. */
export async function chatFor(svc: CoreServices, campaignId: string, campaign: Campaign): Promise<string> {
  const has = await svc.store.getChatOf(campaignId);
  if (has) return has;
  const dids = [...new Set([campaign.dm, ...campaign.party.map((uri) => uri.slice("at://".length))])];
  const members = await Promise.all(
    dids.map(async (did): Promise<Chat["members"][number]> => {
      const seat = await seatOf(svc, campaignId, did);
      return { did, admin: did === campaign.dm, joinedAt: campaign.createdAt, ...(seat ? { character: seat.characterId } : {}) };
    }),
  );
  const id = chatIdFor(campaignId);
  await svc.store.startChat({ id, name: campaign.title, createdAt: campaign.createdAt, members }, campaignId);
  return id;
}

/** Give a new campaign its chat. It's been made either way: `startMissingChats` tries again. */
export async function startChatFor(svc: CoreServices, campaignId: string, campaign: Campaign): Promise<void> {
  try {
    await chatFor(svc, campaignId, campaign);
  } catch (err) {
    await reportFailure(svc, "server", `chat.${campaignId}`, err);
  }
}

/** Runs every 15 minutes (worker.ts), and does nothing once every campaign has one. */
export async function startMissingChats(svc: CoreServices): Promise<void> {
  for (const { id, campaign } of await svc.store.listCampaignsWithoutChat(AT_ONCE)) await startChatFor(svc, id, campaign);
}

/** Somebody's joining a campaign, or has chosen who they are in it. Before they're in its party, so if this fails they can try again. */
export async function joinChatOf(svc: CoreServices, input: { campaignId: string; campaign: Campaign; did: string; character?: string }): Promise<void> {
  const { campaignId, campaign, did, character } = input;
  await svc.store.addChatMember(await chatFor(svc, campaignId, campaign), { did, admin: false, joinedAt: svc.clock().toISOString(), ...(character ? { character } : {}) });
}

/** Somebody's leaving a campaign. It's the only one in its chat, and there's no way yet to leave a chat by itself. */
export async function leaveChatOf(svc: CoreServices, input: { campaignId: string; campaign: Campaign; did: string }): Promise<void> {
  await svc.store.deleteChatMember(await chatFor(svc, input.campaignId, input.campaign), input.did);
}

/** The chats somebody is in, each with the campaigns of theirs in it. One whose campaigns are all deleted isn't there until one's brought back. */
export async function chatsOf(svc: CoreServices, did: string): Promise<ChatSummary[]> {
  const mine = await svc.store.listCampaigns({ did });
  let chats = await svc.store.listChats(did);
  const inOne = new Set(chats.flatMap((c) => c.campaigns));
  const without = mine.filter((c) => !inOne.has(c.id));
  if (without.length > 0) {
    for (const { id, campaign } of without) await chatFor(svc, id, campaign);
    chats = await svc.store.listChats(did);
  }
  return chats.flatMap(({ id, name, members, campaigns }) => {
    const shown = mine.filter((c) => campaigns.includes(c.id));
    if (shown.length === 0) return [];
    return [
      {
        id,
        name,
        members: members.map(({ did: who, admin, character }) => ({ did: who as `did:${string}`, admin, ...(character ? { character } : {}) })),
        campaigns: shown.map((c) => ({ id: c.id, title: c.campaign.title, dm: c.campaign.dm })),
      },
    ];
  });
}

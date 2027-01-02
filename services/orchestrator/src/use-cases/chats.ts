import { groupPath, MAX_RUNNING, type Campaign, type CampaignDetail, type ChatSummary } from "@bardcast/domain";
import type { Chat, ChatWithCampaigns, CoreServices } from "../ports/index.js";
import { reportFailure } from "./failures.js";
import { roadFor } from "./road.js";
import { fireIn } from "./fire.js";
import { mayHost } from "./hosts.js";
import { seatOf, whyNotJoin } from "./seats.js";
import { campaignRole } from "./space-access.js";

/**
 * A chat is the people, and its campaigns are what they play (docs/chats.md).
 * Everyone in a campaign is in its chat, and not the other way round. Who may see
 * or do anything in a campaign is still `campaignRole`'s to say: being in its
 * chat, or its admin, adds nothing. On screen a chat is called a group, because a
 * campaign's own page is already a chat.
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
  await svc.store.startChat({ id, name: campaign.title, startedBy: campaign.dm, createdAt: campaign.createdAt, members }, campaignId);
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

/** Something about a chat and who's in it that can't be done. */
export class PeopleError extends Error {
  constructor(
    readonly code: "not_found" | "forbidden" | "conflict",
    message: string,
  ) {
    super(message);
    this.name = "PeopleError";
  }
}

/** One change at a time to who's in a chat and what's running in it, or two could each see room for one more. */
export const inChat = <T>(svc: CoreServices, chatId: string, work: () => Promise<T>): Promise<T> => (svc.live ? svc.live.inTurn(`chat:${chatId}`, work) : work());

/** The campaigns in a chat that aren't deleted. Its road isn't one (use-cases/road.ts). */
export async function campaignsIn(svc: CoreServices, chat: ChatWithCampaigns): Promise<Array<{ id: string; campaign: Campaign }>> {
  const found = await Promise.all(chat.campaigns.map(async (id) => ({ id, campaign: await svc.store.getCampaign(id) })));
  return found.flatMap(({ id, campaign }) => (campaign && !campaign.road ? [{ id, campaign }] : []));
}

export const runningIn = async (svc: CoreServices, chat: ChatWithCampaigns) => (await campaignsIn(svc, chat)).filter((c) => !c.campaign.endedAt);

/** Whether they may have campaigns run and chapters made in this chat: they may host, or whoever started it may. */
const isHosted = async (svc: CoreServices, chat: Chat, did: string) => (await mayHost(svc, did)) || mayHost(svc, chat.startedBy);

/** Whether a member may start a campaign in it. */
export async function mayStartIn(svc: CoreServices, chat: ChatWithCampaigns, did: string): Promise<ChatSummary["start"]> {
  if (!(await isHosted(svc, chat, did))) return "not_hosted";
  return (await runningIn(svc, chat)).length >= MAX_RUNNING ? "full" : "yes";
}

/** Whether a campaign's DM may have chapters made in it, which Bardcast pays for. */
export async function mayMakeChapters(svc: CoreServices, campaignId: string, campaign: Campaign): Promise<boolean> {
  const chat = await svc.store.getChat(await chatFor(svc, campaignId, campaign));
  return chat ? isHosted(svc, chat, campaign.dm) : mayHost(svc, campaign.dm);
}

/** Tell everyone in a chat but one of them. It's happened, whether or not anyone's phone rings. */
export async function tellChat(svc: CoreServices, chatId: string, what: { about: "started"; ref: string; title: string; except: string }): Promise<void> {
  try {
    const chat = await svc.store.getChat(chatId);
    if (!chat) return;
    const { except, title, ...rest } = what;
    await svc.engagement.notify({
      ...rest,
      title,
      campaignTitle: chat.name,
      url: groupPath(chatId),
      audience: chat.members.map((m) => m.did as `did:${string}`).filter((did) => did !== except),
    });
  } catch (err) {
    await reportFailure(svc, "alerts", chatId, err);
  }
}

/** The chats somebody is in, with every campaign in each that isn't deleted. Of one they're not in, only what it's called and who's playing. */
export async function chatsOf(svc: CoreServices, did: string): Promise<ChatSummary[]> {
  let chats = await svc.store.listChats(did);
  const inOne = new Set(chats.flatMap((c) => c.campaigns));
  const without = (await svc.store.listCampaigns({ did })).filter((c) => !inOne.has(c.id));
  if (without.length > 0) {
    for (const { id, campaign } of without) await chatFor(svc, id, campaign);
    chats = await svc.store.listChats(did);
  }
  const handles = await svc.store.getHandles([...new Set(chats.flatMap((c) => c.members.map((m) => m.did)))]);
  return Promise.all(
    chats.map(async (chat): Promise<ChatSummary> => {
      const [campaigns, start, fire, road, members] = await Promise.all([
        campaignsIn(svc, chat),
        mayStartIn(svc, chat, did),
        fireIn(svc, chat, did),
        roadFor(svc, chat, did),
        Promise.all(
          chat.members.map(async ({ did: who, admin, character }) => {
            const name = character && (await svc.store.getCharacter(character))?.displayName;
            return { did: who as `did:${string}`, admin, ...(handles.has(who) ? { handle: handles.get(who)! } : {}), ...(character && name ? { character: { id: character, name } } : {}) };
          }),
        ),
      ]);
      return {
        id: chat.id,
        name: chat.name,
        members,
        campaigns: campaigns
          .sort((a, b) => b.campaign.createdAt.localeCompare(a.campaign.createdAt))
          .map(({ id, campaign }) => {
            const role = campaignRole(campaign, did);
            return {
              id,
              title: campaign.title,
              dm: campaign.dm,
              players: campaign.party.map((uri) => uri.slice("at://".length) as `did:${string}`),
              ...(campaign.endedAt ? { endedAt: campaign.endedAt } : {}),
              role,
              mayJoin: !role && !whyNotJoin(campaign, did),
            };
          }),
        start,
        ...(road ? { road } : {}),
        fire,
      };
    }),
  );
}

/** For somebody in a campaign: the chat it's in, and the others of theirs running there. */
export async function chatOfCampaign(svc: CoreServices, campaignId: string, campaign: Campaign, did: string): Promise<CampaignDetail["chat"]> {
  const chat = await svc.store.getChat(await chatFor(svc, campaignId, campaign));
  const role = chat && chatRole(chat, did);
  if (!role) return undefined;
  const others = (await runningIn(svc, chat)).filter((c) => c.id !== campaignId && campaignRole(c.campaign, did));
  return { id: chat.id, name: chat.name, admin: role === "admin", others: others.map((c) => ({ id: c.id, title: c.campaign.title })) };
}

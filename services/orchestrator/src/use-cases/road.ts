import { campaignSpace, MAX_STARTED, ROAD_STRETCH_MS, type Campaign, type ChatSummary } from "@bardcast/domain";
import type { ChatWithCampaigns, CoreServices } from "../ports/index.js";
import { chatRole, inChat, PeopleError, runningIn } from "./chats.js";
import { reportFailure } from "./failures.js";
import { leaveCampaign } from "./leaving.js";
import { isPathTalk, learnFromPath, settlePath } from "./path.js";
import { joinParty, SeatError, takeSeat } from "./seats.js";
import { currentSheet } from "./sheets.js";
import { changed } from "./watching.js";

/**
 * A group's road (docs/play.md, "The road"): where its characters talk while no
 * campaign is running. Every group has one, and nobody starts it or runs it. It's
 * kept as a campaign marked `road`, with Bardcast in the DM's place, so the chat,
 * seats and recordings work there as they do on the path.
 *
 * Its recordings are in a space of the group's own at Antiphony, never in
 * anybody's account, because whoever's account it was could leave. What's said
 * there shapes how a character talks, and reaches no campaign and no chapter.
 */

interface Road {
  id: string;
  campaign: Campaign;
}

/** Always the same for a group, so two who open it at once open the same one. */
const roadIdOf = (chatId: string) => `road.${chatId.replace(/^chat\./, "")}`;

const isIn = (campaign: Campaign, did: string) => campaign.party.includes(`at://${did}` as never);

/** A group's road, if it has one yet. */
export async function roadIn(svc: CoreServices, chatId: string): Promise<Road | null> {
  const id = roadIdOf(chatId);
  const campaign = await svc.store.getCampaign(id);
  return campaign && { id, campaign };
}

/** Members whose character isn't on the road yet. */
async function notSeated(svc: CoreServices, chat: ChatWithCampaigns, id: string) {
  const seated = new Set((await svc.store.listSeats(id)).flatMap((s) => (s.seat.closedAt ? [] : [s.characterId])));
  return chat.members.filter((m) => m.character && !seated.has(m.character));
}

/**
 * Put everyone in the group on its road, as the character they came as, making the road if there isn't one. The
 * caller has the group's turn (`inChat`). Only `arriving` is news to the others.
 */
export async function openRoad(svc: CoreServices, chatId: string, arriving?: string): Promise<Road | null> {
  const id = roadIdOf(chatId);
  const chat = await svc.store.getChat(chatId);
  if (!chat || chat.members.length === 0 || (await svc.store.getDeletedCampaign(id))) return null;
  const road = await svc.store.getCampaign(id);
  if (!road) {
    await svc.antiphony.ensureSpace(campaignSpace(id));
    // In the group first: a campaign that wasn't in one would be given one of its own.
    await svc.store.startChat({ ...chat, members: [] }, id);
    await svc.store.putCampaign(id, { title: chat.name, dm: svc.managingApp?.appDid ?? "did:web:bardcast.app", party: [], road: true, createdAt: svc.clock().toISOString() });
  }
  for (const { did } of chat.members) if (!road || !isIn(road, did)) await joinParty(svc, id, did as `did:${string}`);
  for (const { did, character } of await notSeated(svc, chat, id)) {
    try {
      await takeSeat(svc, { campaignId: id, did: did as `did:${string}`, characterId: character!, quietly: did !== arriving });
    } catch (err) {
      // They can still bring somebody themselves.
      if (!(err instanceof SeatError)) throw err;
    }
  }
  await changed(svc, id);
  return roadIn(svc, chatId);
}

/** The road as somebody in the group sees it, put right first if somebody has joined since. */
export async function roadFor(svc: CoreServices, chat: ChatWithCampaigns, did: string): Promise<ChatSummary["road"]> {
  try {
    const [running, now] = await Promise.all([runningIn(svc, chat), roadIn(svc, chat.id)]);
    const open = running.length === 0;
    // While a campaign's running nobody needs one that hasn't been used.
    if (!now && !open) return undefined;
    const inStep = now && chat.members.every((m) => isIn(now.campaign, m.did)) && (!open || (await notSeated(svc, chat, now.id)).length === 0);
    const road = inStep ? now : await inChat(svc, chat.id, () => openRoad(svc, chat.id));
    return road && isIn(road.campaign, did) ? { id: road.id, open } : undefined;
  } catch (err) {
    await reportFailure(svc, "server", roadIdOf(chat.id), err);
    return undefined;
  }
}

/** What's running in a road's group, so there's one place to talk. Null when the road is that place. */
export async function restingFor(svc: CoreServices, roadId: string): Promise<Road | null> {
  const chatId = await svc.store.getChatOf(roadId);
  const chat = chatId && (await svc.store.getChat(chatId));
  return (chat && (await runningIn(svc, chat))[0]) || null;
}

/** A campaign started or stopped. If one's running, the road's talk is over and counts; either way, whoever's on the road sees. */
export async function roadChanged(svc: CoreServices, campaignId: string): Promise<void> {
  const chatId = await svc.store.getChatOf(campaignId);
  const road = chatId && (await roadIn(svc, chatId));
  if (!road) return;
  if (await restingFor(svc, road.id)) {
    await settlePath(svc, road.id);
    await learnFromPath(svc, road.id);
  }
  await changed(svc, road.id);
}

/** No place opens on a road and no chapter's told, so a quiet day ends a stretch of it. True if one has just ended, and there's something to learn. */
export async function endQuietStretch(svc: CoreServices, roadId: string): Promise<boolean> {
  const last = (await svc.store.listTalk(roadId)).filter((t) => isPathTalk(t) && !t.settled).at(-1);
  if (!last || svc.clock().getTime() - Date.parse(last.createdAt) < ROAD_STRETCH_MS) return false;
  await settlePath(svc, roadId);
  return true;
}

/** Somebody's leaving the group, so what they said on its road goes as it does from a campaign. None of it is in their account. */
export async function leaveRoad(svc: CoreServices, { chatId, did, by }: { chatId: string; did: `did:${string}`; by: "player" | "admin" }): Promise<void> {
  const road = await roadIn(svc, chatId);
  if (road && isIn(road.campaign, did)) await leaveCampaign(svc, { campaignId: road.id, did, by });
}

/** The group's going, and nobody can bring its road back, so it's due to be deleted for good straight away. False if there wasn't one. */
export async function forgetRoad(svc: CoreServices, chatId: string): Promise<boolean> {
  const id = roadIdOf(chatId);
  if (await svc.store.getCampaign(id)) await svc.store.markCampaignDeleted(id, new Date(0).toISOString());
  // Still one if it stopped partway before: its rows are there until it's gone for good.
  return (await svc.store.getDeletedCampaign(id)) !== null;
}

/** Start a group with no campaign. Anyone with a character can. */
export async function startGroup(svc: CoreServices, input: { did: `did:${string}`; name: string; characterId: string }): Promise<{ chatId: string; campaignId: string }> {
  const { did, name, characterId } = input;
  if ((await svc.store.getCharacter(characterId))?.player !== did || !(await currentSheet(svc, characterId))) throw new PeopleError("not_found", "You need a character of your own first.");
  const started = (await svc.store.listChats(did)).filter((c) => c.startedBy === did && chatRole(c, did));
  if (started.length >= MAX_STARTED) throw new PeopleError("conflict", `You've started ${MAX_STARTED} groups, which is the most you can. Leave one to start another.`);
  const chatId = `chat.${crypto.randomUUID().slice(0, 8)}`;
  const createdAt = svc.clock().toISOString();
  // A group is kept by what's in it, and to begin with that's its road.
  await svc.store.startChat({ id: chatId, name, startedBy: did, createdAt, members: [{ did, admin: true, character: characterId, joinedAt: createdAt }] }, roadIdOf(chatId));
  await inChat(svc, chatId, () => openRoad(svc, chatId));
  return { chatId, campaignId: roadIdOf(chatId) };
}

import type { Campaign } from "@bardcast/domain";
import type { ChatWithCampaigns, CoreServices } from "../ports/index.js";
import { chatRole, inChat, runningIn } from "./chats.js";
import { joinParty, SeatError, takeSeat, whyNotJoin } from "./seats.js";
import { openRoad } from "./road.js";
import { campaignRole } from "./space-access.js";

/**
 * An invite is to a chat, and only its admins can make one (docs/chats.md). If just one
 * campaign is running there, whoever uses it joins that too. With none, they walk onto its road.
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

/** A new invite. Null if `did` isn't one of its admins. */
export async function makeInvite(svc: CoreServices, chatId: string, did: string): Promise<string | null> {
  const chat = await svc.store.getChat(chatId);
  if (!chat || chatRole(chat, did) !== "admin") return null;
  const code = newCode();
  await svc.store.createInvite({ code, chatId, createdBy: did, createdAt: svc.clock().toISOString() });
  return code;
}

interface Opened {
  chat: ChatWithCampaigns;
  /** What they'd join with it: the campaign running there, if there's just one and they may. */
  joins: { campaignId: string; campaign: Campaign } | null;
}

/** The chat an invite is to, and who made it. Null if it's unknown, as somebody typed it, or has run out. */
export async function invitedBy(svc: CoreServices, code: string): Promise<{ chat: ChatWithCampaigns; by: string } | null> {
  const invite = await svc.store.getInvite(code.trim().toUpperCase());
  if (!invite || svc.clock().getTime() - Date.parse(invite.createdAt) > LASTS_MS) return null;
  const chat = await svc.store.getChat(invite.chatId);
  return chat && { chat, by: invite.createdBy };
}

/** What an invite lets somebody into. Null if it doesn't work. */
export async function openInvite(svc: CoreServices, code: string, did: string): Promise<Opened | null> {
  const invited = await invitedBy(svc, code);
  if (!invited) return null;
  const { chat } = invited;
  const [only, ...more] = await runningIn(svc, chat);
  const joins = only && more.length === 0 && (campaignRole(only.campaign, did) || !whyNotJoin(only.campaign, did));
  return { chat, joins: joins ? { campaignId: only.id, campaign: only.campaign } : null };
}

/** Use one. Null if it doesn't work. Throws a `SeatError` if they can't come as that character. */
export async function acceptInvite(svc: CoreServices, input: { code: string; did: `did:${string}`; characterId?: string }): Promise<(Omit<Opened, "chat"> & { chatId: string; characterId?: string }) | null> {
  const { code, did, characterId } = input;
  const found = await openInvite(svc, code, did);
  if (!found) return null;
  const chatId = found.chat.id;
  return inChat(svc, chatId, async () => {
    // It may have been cancelled while they waited their turn.
    const opened = await openInvite(svc, code, did);
    if (!opened) return null;
    const { joins } = opened;
    if (joins && characterId) {
      const seated = await takeSeat(svc, { campaignId: joins.campaignId, did, characterId });
      return { chatId, joins, characterId: seated.characterId };
    }
    if (characterId && (await svc.store.getCharacter(characterId))?.player !== did) throw new SeatError("That character belongs to another player.", "forbidden");
    await svc.store.addChatMember(chatId, { did, admin: false, joinedAt: svc.clock().toISOString(), ...(characterId ? { character: characterId } : {}) });
    if (joins && !joins.campaign.party.includes(`at://${did}`)) await joinParty(svc, joins.campaignId, did);
    // Somebody already in it isn't arriving.
    const arriving = chatRole(opened.chat, did) ? undefined : did;
    const road = joins || (await runningIn(svc, opened.chat)).length > 0 ? null : await openRoad(svc, chatId, arriving);
    return { chatId, joins: joins ?? (road && { campaignId: road.id, campaign: road.campaign }), ...(characterId ? { characterId } : {}) };
  });
}

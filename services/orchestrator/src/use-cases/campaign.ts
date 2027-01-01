import { campaignPath, campaignSpace, MAX_RUNNING, type Campaign } from "@bardcast/domain";
import type { CoreServices } from "../ports/index.js";
import { openCampaignSpace } from "./campaign-space.js";
import { chatFor, chatRole, inChat, mayStartIn, PeopleError, runningIn, startChatFor, tellChat } from "./chats.js";
import { reportFailure } from "./failures.js";
import { mayHost } from "./hosts.js";
import { takeSeat } from "./seats.js";
import { campaignEvenIfDeleted } from "./space-access.js";

/**
 * Starting a campaign, joining one from its chat, and ending it (docs/chats.md).
 * A campaign that's ended can still be heard and read by everyone in it, but
 * nothing new is said, asked or made: `requireCampaignMember` refuses.
 */

/** Change a campaign as it is now, deleted or not, so what somebody else just saved isn't undone. */
export async function changeCampaign(svc: CoreServices, campaignId: string, edit: (now: Campaign) => Campaign): Promise<Campaign | null> {
  const found = await campaignEvenIfDeleted(svc, campaignId);
  if (!found) return null;
  const next = edit(found.campaign);
  await svc.store.putCampaign(campaignId, next);
  return next;
}

/** A campaign as people are sent it: who's been taken out of it is its DM's business (`takenOut`). */
export const withoutRemoved = ({ removed: _, ...campaign }: Campaign): Campaign => campaign;

/** Start a campaign, in a chat of theirs or with a new one of its own. Null if they may not host. */
export async function startCampaign(
  svc: CoreServices,
  input: { did: `did:${string}`; chatId?: string; fields: Pick<Campaign, "title"> & Partial<Pick<Campaign, "premise" | "calendar" | "groupDid">> },
): Promise<{ id: string; campaign: Campaign } | null> {
  const { did, chatId, fields } = input;
  const id = `campaign.${crypto.randomUUID().slice(0, 8)}`;
  const campaign: Campaign = { ...fields, dm: did, party: [], createdAt: svc.clock().toISOString() };
  const save = async () => {
    await svc.antiphony.ensureSpace(campaignSpace(id));
    await svc.store.putCampaign(id, campaign);
  };

  if (!chatId) {
    if (!(await mayHost(svc, did))) return null;
    await save();
    await startChatFor(svc, id, campaign);
  } else {
    const started = await inChat(svc, chatId, async () => {
      const chat = await svc.store.getChat(chatId);
      if (!chat || !chatRole(chat, did)) throw new PeopleError("not_found", "That group isn't there, or you're not in it.");
      const may = await mayStartIn(svc, chat, did);
      if (may === "full") throw new PeopleError("conflict", FULL);
      if (may === "not_hosted") return false;
      // In the chat first: a campaign that wasn't in one would be given one of its own.
      await svc.store.startChat({ ...chat, members: [] }, id);
      await save();
      return true;
    });
    if (!started) return null;
    await tellChat(svc, chatId, { about: "started", ref: `started.${id}`, title: fields.title, except: did });
  }
  await openCampaignSpace(svc, id);
  return { id, campaign: (await svc.store.getCampaign(id)) ?? campaign };
}

const FULL = `There are already ${MAX_RUNNING} campaigns running in this group. One has to end first.`;

/** Join a campaign from its chat, as one of their characters. Null if there's no such campaign in a chat of theirs. */
export async function joinFromChat(svc: CoreServices, input: { campaignId: string; did: `did:${string}`; characterId: string }): Promise<{ chatId: string; characterId: string } | null> {
  const chatId = await svc.store.getChatOf(input.campaignId);
  if (!chatId) return null;
  // In turn with leaving the chat, which would otherwise be undone by joining.
  return inChat(svc, chatId, async () => {
    const chat = await svc.store.getChat(chatId);
    if (!chat || !chatRole(chat, input.did)) return null;
    const { characterId } = await takeSeat(svc, input);
    return { chatId, characterId };
  });
}

/** End it, or open it again if there's room. The caller has checked who's asking. */
export async function endCampaign(svc: CoreServices, campaignId: string): Promise<void> {
  const before = await svc.store.getCampaign(campaignId);
  if (!before || before.endedAt) return;
  await changeCampaign(svc, campaignId, (now) => ({ ...now, endedAt: now.endedAt ?? svc.clock().toISOString() }));
  await tellPlayers(svc, campaignId, before, "ended");
}

export async function reopenCampaign(svc: CoreServices, campaignId: string): Promise<void> {
  const before = await svc.store.getCampaign(campaignId);
  if (!before?.endedAt) return;
  const chatId = await chatFor(svc, campaignId, before);
  await inChat(svc, chatId, async () => {
    const chat = await svc.store.getChat(chatId);
    if (!chat || !chatRole(chat, before.dm)) throw new PeopleError("conflict", "You've left its group, so it can't be opened again.");
    if ((await runningIn(svc, chat)).length >= MAX_RUNNING) throw new PeopleError("conflict", FULL);
    await changeCampaign(svc, campaignId, ({ endedAt: _, ...now }) => now);
  });
  await tellPlayers(svc, campaignId, before, "reopened");
}

/** Let somebody the DM took out join again. They still have to. */
export async function letBackIn(svc: CoreServices, campaignId: string, did: string): Promise<void> {
  await changeCampaign(svc, campaignId, ({ removed, ...now }) => {
    const left = (removed ?? []).filter((d) => d !== did);
    return { ...now, ...(left.length > 0 ? { removed: left } : {}) };
  });
}

/** Who the DM has taken out, and who they played. */
export async function takenOut(svc: CoreServices, campaignId: string, campaign: Campaign): Promise<Array<{ did: `did:${string}`; name?: string }>> {
  if (!campaign.removed?.length) return [];
  const [seats, handles] = await Promise.all([svc.store.listSeats(campaignId), svc.store.getHandles(campaign.removed)]);
  const played = new Map<string, string>();
  for (const { characterId } of seats) {
    const profile = await svc.store.getCharacter(characterId);
    if (profile?.player) played.set(profile.player, profile.displayName);
  }
  return campaign.removed.map((did) => {
    const name = played.get(did) ?? (handles.has(did) ? `@${handles.get(did)!}` : undefined);
    return { did: did as `did:${string}`, ...(name ? { name } : {}) };
  });
}

/** It's done, whether or not anyone's phone rings. */
async function tellPlayers(svc: CoreServices, campaignId: string, campaign: Campaign, about: "ended" | "reopened"): Promise<void> {
  try {
    await svc.engagement.notify({
      about,
      // The same for both, so opening it again replaces ending it.
      ref: `ended.${campaignId}`,
      campaignTitle: campaign.title,
      url: campaignPath(campaignId),
      audience: campaign.party.map((uri) => uri.slice("at://".length)).filter((did) => did !== campaign.dm) as `did:${string}`[],
    });
  } catch (err) {
    await reportFailure(svc, "alerts", campaignId, err);
  }
}


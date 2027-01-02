import type { AtTheFire, ChatSummary } from "@bardcast/domain";
import type { ChatWithCampaigns, CoreServices } from "../ports/index.js";
import { chatRole, runningIn } from "./chats.js";
import { invitedBy } from "./invites.js";
import { chatWith } from "./people.js";

/**
 * The fire an invite opens on, before anyone signs in (docs/onboarding.md): what
 * the group's called, who sent it, and the characters whose players have said yes
 * to being seen there. That's all a code ever shows somebody we don't know, so
 * anything added to it is added for anyone at all.
 */

/** Any more and nobody stands out. */
const SEATS = 3;
/** How long somebody's in a group before we ask, if they haven't said. */
const ASK_AFTER_MS = 3 * 24 * 60 * 60 * 1000;

/** Who's sitting there: whoever sent the invite, then whoever joined last. */
async function seated(svc: CoreServices, chat: ChatWithCampaigns, sentBy: string): Promise<AtTheFire["friends"]> {
  const yes = chat.members
    .filter((m) => m.atFire && m.character)
    .sort((a, b) => Number(b.did === sentBy) - Number(a.did === sentBy) || b.joinedAt.localeCompare(a.joinedAt));
  const friends: AtTheFire["friends"] = [];
  if (yes.length === 0) return friends;
  // They look as they do in the campaign they're playing, which goes by their place in its party.
  const [playing] = (await runningIn(svc, chat)).sort((a, b) => b.campaign.createdAt.localeCompare(a.campaign.createdAt));
  const places = [...new Set([...(playing?.campaign.party.map((uri) => uri.slice("at://".length)) ?? []), ...chat.members.map((m) => m.did)])];
  for (const { did, character } of yes) {
    if (friends.length === SEATS) break;
    const profile = await svc.store.getCharacter(character!);
    if (profile?.player === did) friends.push({ name: profile.displayName, place: places.indexOf(did) });
  }
  return friends;
}

/** The fire behind an invite, for whoever has the code. Null if it's unknown or has run out. */
export async function fireFor(svc: CoreServices, code: string): Promise<AtTheFire | null> {
  const invited = await invitedBy(svc, code);
  if (!invited) return null;
  const { chat, by } = invited;
  // Somebody who's left isn't saving anyone a seat.
  const from = chatRole(chat, by) ? (await svc.store.getHandles([by])).get(by) : undefined;
  return { group: chat.name, ...(from ? { from } : {}), friends: await seated(svc, chat, by) };
}

/** What a member sees of it: who an invite of theirs would show, and what they've said themselves. */
export async function fireIn(svc: CoreServices, chat: ChatWithCampaigns, did: string): Promise<ChatSummary["fire"]> {
  const me = chat.members.find((m) => m.did === did);
  const waited = me && svc.clock().getTime() - Date.parse(me.joinedAt) >= ASK_AFTER_MS;
  return {
    ...(me?.atFire === undefined ? {} : { mine: me.atFire }),
    ask: Boolean(waited && me.character && me.atFire === undefined),
    there: (await seated(svc, chat, did)).map((f) => f.name),
  };
}

/** Say whether your character may be seen there. Only ever your own. */
export async function sitAtTheFire(svc: CoreServices, input: { chatId: string; did: string; there: boolean }): Promise<void> {
  await chatWith(svc, input.chatId, input.did);
  await svc.store.setAtFire(input.chatId, input.did, input.there);
}

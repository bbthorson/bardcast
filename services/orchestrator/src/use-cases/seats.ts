import {
  campaignPath,
  type Campaign,
  type CampaignSeat,
  type CharacterProfile,
  everyoneIn,
  joinCampaign,
  type OwnCharacter,
  startingKitFor,
} from "@bardcast/domain";
import type { CoreServices } from "../ports/index.js";
import { accessChanged } from "./access-changes.js";
import { changeCampaign } from "./campaign.js";
import { joinChatOf } from "./chats.js";
import { reportFailure } from "./failures.js";
import { accountCopyOf } from "./publish-character.js";
import { currentSheet } from "./sheets.js";

/**
 * Taking a seat (docs/character-creation.md, "Joining"): a player brings one
 * of their own characters to a table, and the table branches a seat from that
 * character's current sheet, reset to the table's starting level. The party
 * lists players; which character each one brought is on their seat.
 */

export class SeatError extends Error {
  constructor(
    message: string,
    readonly code: "not_found" | "forbidden" | "conflict",
  ) {
    super(message);
    this.name = "SeatError";
  }
}

export interface PartyMember {
  /** The player. */
  player: `did:${string}`;
  /** Their character at this table. A player who joined before choosing one is keyed by their DID. */
  id: string;
  profile: CharacterProfile | null;
  seat: CampaignSeat | null;
}

/** The player's character at this table, if they're sitting there. A seat they've left is closed, and doesn't count. */
export async function seatOf(
  svc: CoreServices,
  campaignId: string,
  did: string,
): Promise<{ characterId: string; seat: CampaignSeat; profile: CharacterProfile } | null> {
  for (const { characterId, seat } of await svc.store.listSeats(campaignId)) {
    if (seat.closedAt) continue;
    const profile = await svc.store.getCharacter(characterId);
    if (profile?.player === did) return { characterId, seat, profile };
  }
  return null;
}

/** Every player at the table and the character they brought. */
export async function partyOf(svc: CoreServices, campaignId: string): Promise<PartyMember[]> {
  const campaign = await svc.store.getCampaign(campaignId);
  if (!campaign) return [];
  return Promise.all(
    campaign.party.map(async (uri): Promise<PartyMember> => {
      const player = uri.replace(/^at:\/\//, "") as `did:${string}`;
      const seated = await seatOf(svc, campaignId, player);
      if (seated) return { player, id: seated.characterId, profile: seated.profile, seat: seated.seat };
      // Before character creation, a player's character was keyed by their DID.
      return { player, id: player, profile: await svc.store.getCharacter(player), seat: await svc.store.getSeat(campaignId, player) };
    }),
  );
}

/**
 * The ids of the characters at this table: one per party member, the one on
 * their seat (or their DID, for a member who joined before choosing one).
 * Anything a client names by character id inside a campaign must be in here.
 */
export async function tableCharacterIds(svc: CoreServices, campaignId: string): Promise<Set<string>> {
  return new Set((await partyOf(svc, campaignId)).map((m) => m.id));
}

/** Why somebody in its chat can't join this campaign, if they can't. */
export function whyNotJoin(campaign: Campaign, did: string): SeatError | null {
  if (campaign.endedAt) return new SeatError("This campaign has ended.", "conflict");
  if (campaign.removed?.includes(did)) return new SeatError("Its DM has taken you out of this campaign. Ask them to let you back in.", "forbidden");
  return null;
}

/** Put them in the party. */
export async function joinParty(svc: CoreServices, campaignId: string, did: `did:${string}`): Promise<void> {
  await changeCampaign(svc, campaignId, (now) => ({ ...now, party: [...new Set([...now.party, `at://${did}` as const])] }));
  await accessChanged(svc, campaignId);
}

/**
 * Sit `characterId` down at the table. The player joins the party if they
 * weren't in it. One seat per player per table: bringing the same character
 * again is a no-op, bringing a different one is refused. Somebody who left and
 * comes back as the same character picks up where that character was.
 */
export async function takeSeat(
  svc: CoreServices,
  input: { campaignId: string; did: `did:${string}`; characterId: string; /** Nobody's told: it isn't news that they're here. */ quietly?: boolean },
): Promise<{ characterId: string; seat: CampaignSeat }> {
  const campaign = await svc.store.getCampaign(input.campaignId);
  if (!campaign) throw new SeatError(`no campaign ${input.campaignId}`, "not_found");
  const profile = await svc.store.getCharacter(input.characterId);
  if (!profile) throw new SeatError(`no character ${input.characterId}`, "not_found");
  if (profile.player !== input.did) throw new SeatError("that character belongs to another player", "forbidden");

  const existing = await seatOf(svc, input.campaignId, input.did);
  if (existing) {
    if (existing.characterId === input.characterId) return { characterId: existing.characterId, seat: existing.seat };
    throw new SeatError(`you're already at this table as ${existing.profile.displayName}`, "conflict");
  }

  const inParty = campaign.party.includes(`at://${input.did}`);
  const refused = whyNotJoin(campaign, input.did);
  if (refused && (campaign.endedAt || !inParty)) throw refused;

  const current = await currentSheet(svc, input.characterId);
  if (!current) throw new SeatError(`${profile.displayName} has no sheet yet`, "conflict");

  const sat = await svc.store.getSeat(input.campaignId, input.characterId);
  const { closedAt: left, ...before } = sat ?? {};
  // TODO(bardcast): once players can bring progress home, this seat must remember what they already did.
  const seat = left ? (before as CampaignSeat) : joinCampaign({
    campaign: `at://${input.campaignId}`,
    sheet: current.sheet,
    sheetRef: current.ref,
    startingLevel: campaign.startingLevel ?? 1,
    ...(campaign.gearPolicy ? { gearPolicy: campaign.gearPolicy } : {}),
    startingKit: startingKitFor(current.sheet.class, current.sheet.background, "start"),
    createdAt: svc.clock().toISOString(),
  });
  await joinChatOf(svc, { campaignId: input.campaignId, campaign, did: input.did, character: input.characterId });
  await svc.store.putSeat(input.campaignId, input.characterId, seat);

  if (!inParty) await joinParty(svc, input.campaignId, input.did);
  if (!sat && !input.quietly) await tellOfArrival(svc, { campaignId: input.campaignId, campaign, did: input.did, name: profile.displayName });
  return { characterId: input.characterId, seat };
}

/** Once, when somebody new sits down. Coming back isn't news. */
async function tellOfArrival(svc: CoreServices, input: { campaignId: string; campaign: Campaign; did: string; name: string }): Promise<void> {
  const { campaignId, campaign, did, name } = input;
  const audience = everyoneIn(campaign).filter((d) => d !== did);
  if (audience.length === 0) return;
  // They're in, whether or not anyone's phone rings.
  try {
    await svc.engagement.notify({ about: "arrived", ref: `arrived.${campaignId}.${did}`, campaignTitle: campaign.title, title: name, url: campaignPath(campaignId), audience });
  } catch (err) {
    await reportFailure(svc, "alerts", campaignId, err);
  }
}

/** The player's own characters that can take a seat: saved, with a sheet. */
export async function charactersOf(
  svc: CoreServices,
  did: string,
): Promise<OwnCharacter[]> {
  const made = (await svc.store.listCreations(did)).flatMap(({ creation }) => (creation.character ? [creation.character] : []));
  const out: OwnCharacter[] = [];
  for (const id of made) {
    const [profile, sheet] = await Promise.all([svc.store.getCharacter(id), currentSheet(svc, id)]);
    if (profile?.player === did && sheet) {
      const account = await accountCopyOf(svc, id);
      out.push({ id, profile, level: 1 + sheet.sheet.advancements.length, sheet: sheet.sheet, ...(account ? { account } : {}) });
    }
  }
  return out;
}

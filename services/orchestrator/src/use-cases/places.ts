import {
  campaignPath,
  MAX_MOMENTS,
  pickMoment,
  placeIsOver,
  placeTemplate,
  withoutOwnMoment,
  type Chapter,
  type Moment,
  type Place,
  type PlaceForPlayer,
  type PlaceTemplateId,
  type PromptIntent,
  type ReadinessAxis,
} from "@bardcast/domain";
import type { CoreServices, StoryPromptIdea } from "../ports/index.js";
import { checkReadiness } from "./check-readiness.js";
import { asks } from "./prompt-answers.js";
import { settlePath } from "./path.js";
import { publishPrompt } from "./publish-prompt.js";
import { partyOf, type PartyMember } from "./seats.js";
import { storyIdeas } from "./suggest-prompts.js";
import { reportFailure } from "./failures.js";

/**
 * Places (docs/places.md): Bardcast drafts things to do in the tavern or at
 * camp, the DM decides which are in, and opening the place asks them all.
 *
 * Drafts live only on the place. A moment becomes a `Prompt`, which players can
 * list, in `openPlace` and nowhere else.
 */

export class PlaceError extends Error {
  constructor(
    readonly code: "not_found" | "conflict" | "invalid" | "unavailable",
    message: string,
  ) {
    super(message);
    this.name = "PlaceError";
  }
}

/** What the DM can write or change about a moment. */
export type MomentFields = Pick<Moment, "title" | "scene" | "audience" | "heardBy" | "intent" | "spot">;

const isFor = (moment: Moment, member: PartyMember) => asks({ audience: moment.audience.map((id) => `at://${id}` as const) }, member);

/**
 * Where the party is, as its DM sees it. Every campaign starts at a tavern, and once a chapter has
 * been told the party camps where it left them. A place nobody has touched is
 * described, not stored: the first change saves it.
 */
export async function currentPlace(svc: CoreServices, campaignId: string): Promise<Place> {
  const [places, chapters] = await Promise.all([svc.store.listPlaces(campaignId), svc.store.listChapters(campaignId)]);
  const latest = places.at(-1);
  if (latest && !placeIsOver(latest, chapters)) return latest;
  return newPlace(campaignId, latest ? latest.index + 1 : 0, chapters, svc.clock().toISOString());
}

function newPlace(campaignId: string, index: number, chapters: Chapter[], createdAt: string): Place {
  const onTheRoad = index > 0 || chapters.some((ch) => ch.status === "ready");
  const template: PlaceTemplateId = onTheRoad ? "camp" : "tavern";
  return { campaign: `at://${campaignId}`, index, template, name: placeTemplate(template).name, moments: [], createdAt };
}

/** The place as one player may see it, or null until the DM opens it. Never says there's something here for someone else. */
export async function placeForPlayer(svc: CoreServices, input: { campaignId: string; did: string }): Promise<PlaceForPlayer | null> {
  const [place, party] = await Promise.all([currentPlace(svc, input.campaignId), partyOf(svc, input.campaignId)]);
  const me = party.find((m) => m.player === input.did);
  if (!place.openedAt || !me) return null;
  return {
    template: place.template,
    name: place.name,
    moments: place.moments.flatMap((m) => (m.promptUri && isFor(m, me) ? [{ spot: m.spot, promptUri: m.promptUri }] : [])),
  };
}

/** Load, change, save. */
async function change(svc: CoreServices, campaignId: string, edit: (place: Place, party: PartyMember[]) => void): Promise<Place> {
  const [stored, party] = await Promise.all([currentPlace(svc, campaignId), partyOf(svc, campaignId)]);
  const place = structuredClone(stored);
  edit(place, party);
  await svc.store.putPlace(campaignId, place);
  return place;
}

export function describePlace(svc: CoreServices, campaignId: string, input: { name?: string | undefined; aim?: string | undefined }): Promise<Place> {
  return change(svc, campaignId, (place) => {
    if (input.name !== undefined) place.name = input.name;
    if (input.aim !== undefined) place.aim = input.aim;
  });
}

export function addMoment(
  svc: CoreServices,
  campaignId: string,
  input: Omit<MomentFields, "spot"> & { spot?: string | undefined },
): Promise<Place> {
  return change(svc, campaignId, (place, party) => {
    checkRoom(place);
    checkFields(place, party, input);
    // The DM wrote it, so there's nothing to approve.
    place.moments.push({ ...input, id: momentId(), spot: input.spot ?? freeSpot(place), status: "kept" });
  });
}

export function changeMoment(
  svc: CoreServices,
  campaignId: string,
  id: string,
  input: { [K in keyof Omit<MomentFields, "intent">]?: MomentFields[K] | undefined } & { status?: Moment["status"] | undefined },
): Promise<Place> {
  return change(svc, campaignId, (place, party) => {
    const moment = unopened(place, id);
    checkFields(place, party, input);
    Object.assign(moment, Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)));
  });
}

export function removeMoment(svc: CoreServices, campaignId: string, id: string): Promise<Place> {
  return change(svc, campaignId, (place) => {
    unopened(place, id);
    place.moments = place.moments.filter((m) => m.id !== id);
  });
}

/** They've left: nothing players haven't seen yet waits on them. One that was only for them goes, or it would become everyone's. */
export async function forgetMomentsFor(svc: CoreServices, campaignId: string, member: Pick<PartyMember, "id" | "player">): Promise<void> {
  const theirs = (id: string) => id === member.id || id === member.player;
  const place = await currentPlace(svc, campaignId);
  if (!place.moments.some((m) => !m.promptUri && m.audience.some(theirs))) return;
  await change(svc, campaignId, (now) => {
    now.moments = now.moments.flatMap((m) => {
      if (m.promptUri || !m.audience.some(theirs)) return [m];
      const audience = m.audience.filter((id) => !theirs(id));
      return audience.length > 0 ? [{ ...m, audience }] : [];
    });
  });
}

/** Another idea in its place: same spot, same people, and back to waiting on the DM. */
export async function swapMoment(svc: CoreServices, campaignId: string, id: string): Promise<Place> {
  const place = await currentPlace(svc, campaignId);
  const old = unopened(place, id);
  const only = old.audience.length === 1 ? old.audience[0]! : null;
  const [idea] = await ideasFor(svc, campaignId, place, { count: 1, spots: [old.spot], spotlight: only ? [{ characterId: only }] : [] });
  if (!idea) throw new PlaceError("unavailable", "We couldn't think of anything else just now. Try again in a minute.");
  return change(svc, campaignId, (now) => {
    const moment = unopened(now, id);
    Object.assign(moment, { title: idea.title, intent: idea.intent, status: "draft" });
    if (idea.scene) moment.scene = idea.scene;
    else delete moment.scene;
  });
}

/**
 * Draft things to do: something of their own for everyone who has nothing yet,
 * and a little for the whole party. Adds to what's there, and never changes it.
 */
export async function draftMoments(svc: CoreServices, campaignId: string): Promise<Place> {
  const [place, party] = await Promise.all([currentPlace(svc, campaignId), partyOf(svc, campaignId)]);
  const missing = withoutOwnMoment(place, party);
  checkRoom(place);
  const readiness = await checkReadiness(svc, { campaignId, characterIds: party.map((m) => m.id) });
  const learn = new Map(readiness.blocking.map((b) => [b.characterId, b.nextFocus]));
  const spotlight = missing.map((characterId) => {
    const focus = learn.get(characterId);
    return { characterId, ...(focus ? { learn: focus } : {}) };
  });
  // An empty place gets a little for everyone too, so the first to arrive has something to do.
  const count = Math.min(MAX_MOMENTS - place.moments.length, missing.length + (place.moments.length === 0 ? 2 : 1));
  const ideas = await ideasFor(svc, campaignId, place, { count, spotlight });

  // Nobody is left out because the writer forgot them, or couldn't be reached.
  const covered = new Set(ideas.map((i) => i.characterId));
  const asked = new Set([...place.moments, ...(await svc.store.listPrompts(campaignId))].map((m) => m.title));
  const stand = spotlight
    .filter((s) => !covered.has(s.characterId))
    .map(({ characterId, learn: draws = "story" }: { characterId: string; learn?: PromptIntent }): StoryPromptIdea => {
      const { title, scene } = pickMoment({ draws, place: place.template, asked });
      asked.add(title);
      return { title, scene, intent: draws, characterId, rationale: "" };
    });
  const all = [...stand, ...ideas].slice(0, MAX_MOMENTS - place.moments.length);
  if (all.length === 0) throw new PlaceError("unavailable", "We couldn't think of anything just now. Try again in a minute, or write one yourself.");

  return change(svc, campaignId, (now) => {
    for (const idea of all) {
      if (now.moments.length >= MAX_MOMENTS) break;
      const spots = placeTemplate(now.template).spots;
      const spot = idea.spot && spots.some((s) => s.id === idea.spot) ? idea.spot : freeSpot(now);
      now.moments.push({
        id: momentId(),
        spot,
        title: idea.title,
        ...(idea.scene ? { scene: idea.scene } : {}),
        audience: idea.characterId ? [idea.characterId] : [],
        heardBy: spots.find((s) => s.id === spot)?.heardBy ?? "party",
        intent: idea.intent,
        status: "draft",
      });
    }
  });
}

/**
 * Open the place: ask everything the DM kept, and tell players once. Opening it
 * again puts in whatever has been kept since.
 *
 * Each moment is saved as it's asked, so if one fails, trying again carries on
 * from there rather than asking the others twice.
 */
export async function openPlace(svc: CoreServices, input: { campaignId: string; dmDid: `did:${string}` }): Promise<Place> {
  const { campaignId, dmDid } = input;
  const [campaign, stored, party] = await Promise.all([svc.store.getCampaign(campaignId), currentPlace(svc, campaignId), partyOf(svc, campaignId)]);
  const place = structuredClone(stored);
  const kept = place.moments.filter((m) => m.status === "kept");
  const waiting = kept.filter((m) => !m.promptUri);
  if (waiting.length === 0) throw new PlaceError("conflict", "There's nothing new to put in. Keep a moment first.");
  if (!place.openedAt) {
    const missing = withoutOwnMoment({ moments: kept }, party);
    if (missing.length > 0) {
      const names = party.filter((m) => missing.includes(m.id)).map((m) => m.profile?.displayName ?? "a new player");
      throw new PlaceError("conflict", `Keep something just for ${names.join(" and ")} first.`);
    }
  }

  for (const moment of waiting) {
    const prompt = await publishPrompt(svc, {
      campaignId,
      promptId: `prompt.${campaignId}.${place.index}.${moment.id}`,
      title: moment.title,
      ...(moment.scene ? { scene: moment.scene } : {}),
      dmDid,
      audience: moment.audience,
      intent: moment.intent,
      heardBy: moment.heardBy,
      quiet: true,
    });
    moment.promptUri = prompt.antiphonyPromptUri!;
    await svc.store.putPlace(campaignId, place);
  }
  const arriving = !place.openedAt;
  place.openedAt ??= svc.clock().toISOString();
  await svc.store.putPlace(campaignId, place);
  // That's the end of the path, so what they said on it counts now.
  if (arriving) await settlePath(svc, campaignId);

  // It's open whether or not anyone's phone rings.
  try {
    await svc.engagement.notify({
      about: "place",
      ref: `place.${campaignId}.${place.index}`,
      campaignTitle: campaign?.title ?? "Your campaign",
      title: place.name,
      url: campaignPath(campaignId),
      audience: party.filter((m) => m.player !== dmDid && waiting.some((w) => isFor(w, m))).map((m) => m.player),
    });
  } catch (err) {
    await reportFailure(svc, "alerts", `place.${campaignId}.${place.index}`, err);
  }
  return place;
}

/** Ideas from the writer that belong in this place, and don't repeat what's already in it. */
async function ideasFor(
  svc: CoreServices,
  campaignId: string,
  place: Place,
  input: { count: number; spots?: string[]; spotlight: Array<{ characterId: string; learn?: ReadinessAxis }> },
): Promise<StoryPromptIdea[]> {
  const template = placeTemplate(place.template);
  const party = await partyOf(svc, campaignId);
  return storyIdeas(svc, {
    campaignId,
    characterIds: party.map((m) => m.id),
    count: input.count,
    avoid: place.moments.map((m) => ({ title: m.title, ...(m.scene ? { scene: m.scene } : {}), intent: m.intent })),
    place: {
      name: place.name,
      about: template.about,
      ...(place.aim ? { aim: place.aim } : {}),
      spots: template.spots.filter((s) => !input.spots || input.spots.includes(s.id)).map(({ id, about }) => ({ id, about })),
    },
    spotlight: input.spotlight,
  });
}

function checkRoom(place: Place): void {
  if (place.moments.length >= MAX_MOMENTS) throw new PlaceError("conflict", `${place.name} is full. Take something out first.`);
}

function checkFields(place: Place, party: PartyMember[], input: { spot?: string | undefined; audience?: string[] | undefined }): void {
  if (input.spot !== undefined && !placeTemplate(place.template).spots.some((s) => s.id === input.spot)) {
    throw new PlaceError("invalid", `There's no such spot in ${place.name}.`);
  }
  if (input.audience?.some((id) => !party.some((m) => m.id === id || m.player === id))) {
    throw new PlaceError("invalid", "That character isn't in this campaign.");
  }
}

/** A moment players haven't seen. Once it's been asked it can't change under them. */
function unopened(place: Place, id: string): Moment {
  const moment = place.moments.find((m) => m.id === id);
  if (!moment) throw new PlaceError("not_found", "That moment isn't here any more.");
  if (moment.promptUri) throw new PlaceError("conflict", "Players can already see this one, so it can't change.");
  return moment;
}

/** The spot with the least going on. */
function freeSpot(place: Place): string {
  const busy = (id: string) => place.moments.filter((m) => m.spot === id).length;
  return placeTemplate(place.template).spots.reduce((a, b) => (busy(b.id) < busy(a.id) ? b : a)).id;
}

const momentId = () => crypto.randomUUID().slice(0, 8);

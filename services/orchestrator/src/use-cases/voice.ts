import { inSpaceOf, type TrainVoiceResponse, type VoiceProfile } from "@bardcast/domain";
import type { CoreServices } from "../ports/index.js";
import { reportFailure } from "./failures.js";
import { readFromAccount } from "./own-space.js";
import { changed } from "./watching.js";

/**
 * Voice clone lifecycle (docs/character-creation.md, docs/hosting.md).
 *
 * One voice profile per player (keyed by their DID), shared across every
 * character they bring to a table. Consent is a real, revocable gate: nothing
 * is sent to the VoiceCloner until the player explicitly consents, and
 * revocation deletes the provider-side model.
 */

export class VoiceError extends Error {
  constructor(
    message: string,
    readonly code: "conflict" | "invalid",
  ) {
    super(message);
    this.name = "VoiceError";
  }
}

type PlayerDid = `did:${string}`;

/** Enough for a good clone; more only makes it slower to build. */
export const MAX_VOICE_SAMPLES = 8;

/**
 * What the player said out loud while making characters, as links a voice
 * can be built from: the longest answers first, since a few words tell a clone
 * little.
 */
export async function creationSamples(svc: CoreServices, did: string): Promise<string[]> {
  const spoken = (await svc.store.listCreations(did))
    .flatMap(({ creation }) => creation.turns)
    .flatMap((t) => (t.reply?.uri && !t.reply.unheard ? [{ uri: t.reply.uri, length: t.reply.transcript?.length ?? 0 }] : []))
    .sort((a, b) => b.length - a.length);
  const uris = [...new Set(spoken.map((s) => s.uri))].slice(0, MAX_VOICE_SAMPLES);
  const link = async (uri: string) => (inSpaceOf(uri, did) ? (await readFromAccount(svc, uri))?.audioUrl : svc.antiphony.playbackUrl(uri));
  const urls = await Promise.all(uris.map((uri) => link(uri).catch(() => undefined)));
  return urls.filter((u): u is string => Boolean(u));
}

/** What they've said in campaigns since, newest first. What's been deleted, or went when they left, has no link to give. */
async function campaignSamples(svc: CoreServices, did: string, most: number): Promise<string[]> {
  if (most <= 0) return [];
  const theirs = (await svc.store.listCreations(did)).flatMap(({ creation }) => creation.character ?? []);
  const models = await Promise.all(theirs.map((id) => svc.store.getBehavior(id)));
  const uris = [...new Set(models.flatMap((b) => b?.sourceReplies ?? []).reverse())].slice(0, most);
  const urls = await Promise.all(uris.map(async (uri) => (await readFromAccount(svc, uri).catch(() => null))?.audioUrl ?? (await svc.antiphony.playbackUrl(uri).catch(() => undefined))));
  return urls.filter((u): u is string => Boolean(u));
}

/**
 * Resolve the voice profile for a character. A character owned by a player uses
 * that player's single DID-keyed voice profile; legacy/test characters without
 * an owning `player` DID fall back to a voice stored under `characterId`.
 */
export async function resolveCharacterVoice(svc: CoreServices, characterId: string): Promise<VoiceProfile | null> {
  const profile = await svc.store.getCharacter(characterId);
  if (profile?.player) {
    const byPlayer = await svc.store.getVoice(profile.player);
    if (byPlayer) return byPlayer;
  }
  return svc.store.getVoice(characterId);
}

/**
 * The provider model to speak a character in, or nothing. A clone is used only
 * while its player consents and it is an active IVC/PVC: revoking consent stops
 * every new chapter from using it, whatever is still stored.
 */
export function usableVoiceRef(voice: VoiceProfile | null | undefined): string | undefined {
  if (!voice?.consent || !voice.modelRef) return undefined;
  return voice.status === "ivc" || voice.status === "pvc" ? voice.modelRef : undefined;
}

/**
 * A stock voice for each of these who has none of their own. A place in the
 * party means the same voice every time, whatever the others decide; two share
 * one only when there are no more to give.
 */
export function stockVoicesFor(inOrder: readonly string[], own: Readonly<Record<string, string>>, stock: readonly string[]): Record<string, string> {
  const given: Record<string, string> = {};
  if (stock.length === 0) return given;
  const taken = new Set<string>();
  for (const [place, id] of inOrder.entries()) {
    if (own[id]) continue;
    const fromTheirs = stock.map((_, i) => stock[(place + i) % stock.length]!);
    const voice = fromTheirs.find((v) => !taken.has(v)) ?? fromTheirs[0]!;
    taken.add(voice);
    given[id] = voice;
  }
  return given;
}

/** Storage key for a character's voice profile (the player's DID when known). */
export async function voiceKeyForCharacter(svc: CoreServices, characterId: string): Promise<string> {
  const profile = await svc.store.getCharacter(characterId);
  return profile?.player ?? characterId;
}

export async function getVoiceProfile(svc: CoreServices, input: { did: PlayerDid }): Promise<VoiceProfile | null> {
  return svc.store.getVoice(input.did);
}

/** Record explicit consent. Safe to call repeatedly; keeps an active clone intact. */
export async function grantVoiceConsent(svc: CoreServices, input: { did: PlayerDid }): Promise<VoiceProfile> {
  const existing = await svc.store.getVoice(input.did);
  if (existing?.consent) return existing;
  const next: VoiceProfile = {
    status: "unlinked",
    consent: true,
    createdAt: existing?.createdAt ?? svc.clock().toISOString(),
  };
  await svc.store.putVoice(input.did, next);
  return next;
}

/** Link a user-owned ElevenLabs Professional Voice Clone via its private share link. */
export async function linkVoicePvc(
  svc: CoreServices,
  input: { did: PlayerDid; sharingLink: string },
): Promise<VoiceProfile> {
  const existing = await svc.store.getVoice(input.did);
  if (!existing?.consent) {
    throw new VoiceError("Consent is required before linking a voice clone.", "conflict");
  }
  const link = input.sharingLink.trim();
  if (!link) throw new VoiceError("A sharing link is required.", "invalid");

  const previousRef = existing.modelRef;
  const voiceId = await svc.voice.linkSharedPvc({ sharingLink: link });
  // If replacing an existing IVC, clean up the old clone so slots don't leak.
  if (previousRef && existing.status === "ivc" && previousRef !== voiceId) {
    await svc.voice.revoke(previousRef);
  }

  const next: VoiceProfile = {
    consent: true,
    status: "pvc",
    modelRef: voiceId,
    createdAt: existing.createdAt,
  };
  await svc.store.putVoice(input.did, next);
  return next;
}

/**
 * Train an Instant Voice Clone from what the player said making characters, and
 * in campaigns since. They're asked when an episode is next, so there's usually
 * plenty. If there's no recording at all, leaves
 * consent active with status "unlinked" so their next campaign reply triggers
 * IVC creation automatically.
 */
export async function trainVoiceIvc(
  svc: CoreServices,
  input: { did: PlayerDid; force?: boolean },
): Promise<TrainVoiceResponse> {
  const existing = await svc.store.getVoice(input.did);
  if (!existing?.consent) {
    throw new VoiceError("Consent is required before training a voice clone.", "conflict");
  }
  if (!input.force && existing.status === "ivc" && existing.modelRef) {
    return { profile: existing, trained: true, sampleCount: 0 };
  }

  const making = await creationSamples(svc, input.did);
  const sampleAudioUrls = [...making, ...(await campaignSamples(svc, input.did, MAX_VOICE_SAMPLES - making.length))];
  if (sampleAudioUrls.length === 0) {
    return { profile: existing, trained: false, sampleCount: 0 };
  }

  const previousRef = existing.status === "ivc" ? existing.modelRef : undefined;
  const voiceId = await svc.voice.createIvc({ characterId: input.did, sampleAudioUrls }).catch(async (err: unknown) => {
    await reportFailure(svc, "voice_clone", input.did, err);
    throw err;
  });
  if (previousRef && previousRef !== voiceId) {
    await svc.voice.revoke(previousRef);
  }

  const next: VoiceProfile = {
    consent: true,
    status: "ivc",
    modelRef: voiceId,
    createdAt: existing.createdAt,
  };
  await svc.store.putVoice(input.did, next);
  await tellCampaigns(svc, input.did);
  return { profile: next, trained: true, sampleCount: sampleAudioUrls.length };
}

/** What somebody said about their voice may have been all an episode was waiting for. */
async function tellCampaigns(svc: CoreServices, did: string): Promise<void> {
  await Promise.all((await svc.store.listCampaigns({ did })).map(({ id }) => changed(svc, id)));
}

/** No to a clone, first time or changing their mind: delete any provider-side model, and their characters speak in a stock voice. */
export async function revokeVoice(svc: CoreServices, input: { did: PlayerDid }): Promise<VoiceProfile> {
  const existing = await svc.store.getVoice(input.did);
  if (existing?.modelRef) {
    await svc.voice.revoke(existing.modelRef);
  }
  const next: VoiceProfile = {
    status: "unlinked",
    consent: false,
    createdAt: existing?.createdAt ?? svc.clock().toISOString(),
  };
  await svc.store.putVoice(input.did, next);
  await tellCampaigns(svc, input.did);
  return next;
}

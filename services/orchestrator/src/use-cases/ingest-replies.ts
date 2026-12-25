import type { AtUri, CampaignSeat, PromptIntent, SyncRepliesResponse } from "@bardcast/domain";
import type { CoreServices } from "../ports/index.js";
import { inferTraits, mergeTraits } from "./infer-traits.js";
import type { Reply } from "./campaign-space.js";
import { repliesFrom } from "./private-questions.js";
import { partyOf } from "./seats.js";
import { creationSamples, MAX_VOICE_SAMPLES, resolveCharacterVoice, voiceKeyForCharacter } from "./voice.js";
import { reportFailure } from "./failures.js";

export interface IngestRepliesInput {
  /** The campaign the prompt belongs to. The sheet these replies build is scoped to it. */
  campaignId: string;
  /** The character whose player authored the replies. */
  characterId: string;
  /** Antiphony prompt whose replies to pull. */
  antiphonyPromptUri: AtUri;
  /** The prompt's intent — which signal axis these replies primarily feed. */
  intent: PromptIntent;
}

/**
 * Step 2 of the loop: fold a character's new audio replies into their derived
 * signal. Replies are the raw material for all three readiness axes.
 *
 * Updates provenance, infers sheet traits from transcripts through the
 * DecisionModel, accumulates behavior exemplars, and advances the voice clone.
 */
export async function ingestReplies(svc: CoreServices, input: IngestRepliesInput): Promise<void> {
  return oneAtATime(svc, input.characterId, () => ingest(svc, input));
}

/** What a character said anywhere but in answer to a question: learned from just the same. The whole party heard it. */
export function foldReplies(svc: CoreServices, input: Omit<Learning, "toDmOnly">, replies: Said[]): Promise<void> {
  return oneAtATime(svc, input.characterId, () => foldIn(svc, { ...input, toDmOnly: false }, replies));
}

/** An answer is read when it's sent, when its words come, and when the DM checks. At once, one would undo another, or clone the voice twice. */
const oneAtATime = (svc: CoreServices, characterId: string, work: () => Promise<void>) => (svc.live ? svc.live.inTurn(`signal:${characterId}`, work) : work());

async function ingest(svc: CoreServices, input: IngestRepliesInput): Promise<void> {
  const [campaign, prompts, profile] = await Promise.all([
    svc.store.getCampaign(input.campaignId),
    svc.store.listPrompts(input.campaignId),
    svc.store.getCharacter(input.characterId),
  ]);
  const prompt = prompts.find((p) => p.antiphonyPromptUri === input.antiphonyPromptUri);
  // Multi-player prompts carry replies from the whole table: only fold this
  // character's own player's replies into their seat, behavior, and voice.
  // Someone who joined without a character is known by their DID.
  const player = profile?.player ?? (input.characterId.startsWith("did:") ? input.characterId : undefined);
  const replies =
    prompt && campaign && player
      ? await repliesFrom(svc, { campaignId: input.campaignId, prompt, dm: campaign.dm }, [{ player: player as `did:${string}` }])
      : (await svc.antiphony.listReplies(input.antiphonyPromptUri)).filter((r) => !player || r.authorDid === player);
  // Read from the stored question, not the caller: what was said only to the DM stays marked.
  await foldIn(svc, { ...input, toDmOnly: prompt?.heardBy === "dm" }, replies);
}

type Said = Omit<Reply, "cid">;
type Learning = Pick<IngestRepliesInput, "campaignId" | "characterId" | "intent"> & { toDmOnly: boolean };

async function foldIn(svc: CoreServices, input: Learning, replies: Said[]): Promise<void> {
  const profile = await svc.store.getCharacter(input.characterId);
  const replyUris = replies.map((r) => r.uri);
  await requestMissingTranscripts(svc, replies);
  const now = svc.clock().toISOString();

  // --- Seat: record provenance; infer traits from transcripts. ---
  // Campaign-scoped: replies to this campaign's prompts only shape this
  // campaign's seat. A character arriving with no seat gets an empty one; their
  // own sheet is never written here. Behavior and voice below are durable.
  if (input.intent === "sheet" || input.intent === "story") {
    const seat: CampaignSeat = (await svc.store.getSeat(input.campaignId, input.characterId)) ?? {
      campaign: `at://${input.campaignId}`,
      character: `at://${input.characterId}`,
      startingLevel: 1,
      startingItems: [],
      advancements: [],
      traits: [],
      sourceReplies: [],
      createdAt: now,
    };
    seat.sourceReplies = dedupe([...seat.sourceReplies, ...replyUris]);
    const transcripts = replies.map((r) => r.transcript).filter((t): t is string => Boolean(t));
    try {
      const inferred = await inferTraits(svc.decisions, { profile, transcripts });
      seat.traits = mergeTraits(seat.traits, inferred);
    } catch (err) {
      // Inference is best effort: a decision-model outage must not stop the
      // replies from feeding provenance, behavior, and voice. The next ingest
      // of this prompt re-reads the same replies and tries again.
      await reportFailure(svc, "reading", input.characterId, err);
    }
    // TODO(bardcast): infer drives too. They belong on the durable
    // CharacterProfile, not the seat.
    await svc.store.putSeat(input.campaignId, input.characterId, seat);
  }

  // --- Behavior: accumulate exemplar lines from transcripts. ---
  if (input.intent === "behavior" || input.intent === "story") {
    const behavior = (await svc.store.getBehavior(input.characterId)) ?? {
      modelRef: null,
      exemplars: [],
      sourceReplies: [],
      updatedAt: now,
    };
    const newExemplars = replies.map((r) => r.transcript).filter((t): t is string => Boolean(t));
    behavior.exemplars = dedupe([...behavior.exemplars, ...newExemplars]).slice(0, 256);
    if (input.toDmOnly && newExemplars.length > 0) {
      behavior.privateExemplars = dedupe([...(behavior.privateExemplars ?? []), ...newExemplars]).slice(0, 256);
    }
    behavior.sourceReplies = dedupe([...behavior.sourceReplies, ...replyUris]);
    behavior.updatedAt = now;
    await svc.store.putBehavior(input.characterId, behavior);
  }

  // --- Voice: feed reply audio to the cloner once to create an IVC. ---
  // Only train when consented and still unlinked so repeat ingests don't leak
  // provider voice slots.
  if (input.intent === "voice" || input.intent === "story") {
    const existing = await resolveCharacterVoice(svc, input.characterId);
    if (existing?.consent && existing.status === "unlinked") {
      const spokenHere = replies.map((r) => r.audioUrl).filter((u): u is string => Boolean(u));
      if (spokenHere.length > 0) {
        const voiceKey = await voiceKeyForCharacter(svc, input.characterId);
        // What they said while making the character counts too: it may just not have been enough alone.
        const sampleAudioUrls = [...spokenHere, ...(await creationSamples(svc, voiceKey))].slice(0, MAX_VOICE_SAMPLES);
        const voiceId = await svc.voice.createIvc({ characterId: voiceKey, sampleAudioUrls }).catch(async (err: unknown) => {
          await reportFailure(svc, "voice_clone", input.characterId, err);
          throw err;
        });
        await svc.store.putVoice(voiceKey, {
          consent: true,
          status: "ivc",
          modelRef: voiceId,
          createdAt: existing.createdAt || now,
        });
      }
    }
  }
}

/** A transcript normally takes seconds. */
const TRANSCRIPT_LATE_MS = 15 * 60 * 1000;

/**
 * Replies recorded before Bardcast asked for transcripts have none, and a
 * chapter skips a reply it can't read. Ask for them now; a later sync picks
 * the words up. Best effort: this must not stop the rest of the ingest.
 */
async function requestMissingTranscripts(svc: CoreServices, replies: Said[]): Promise<void> {
  await Promise.all(
    replies.map(async (r) => {
      const late = r.transcription === "pending" && svc.clock().getTime() - Date.parse(r.createdAt) > TRANSCRIPT_LATE_MS;
      if (!r.transcript && (r.transcription === "failed" || late)) {
        await reportFailure(svc, "transcript", r.uri, new Error(late ? "Still no transcript." : "Antiphony couldn't transcribe it."));
      }
      if (r.transcript || r.transcription || !r.authorDid) return;
      try {
        await svc.antiphony.requestTranscript({ replyUri: r.uri, actingDid: r.authorDid as `did:${string}` });
      } catch (err) {
        await reportFailure(svc, "transcript", r.uri, err);
      }
    }),
  );
}

/**
 * Re-ingest every published prompt for every matching party member in a
 * campaign. Useful when Antiphony finishes async transcription after a player's
 * initial reply upload.
 */
export async function syncCampaignReplies(
  svc: CoreServices,
  input: { campaignId: string },
): Promise<SyncRepliesResponse> {
  const [prompts, party] = await Promise.all([
    svc.store.listPrompts(input.campaignId),
    partyOf(svc, input.campaignId),
  ]);

  const synced = new Set<string>();
  for (const prompt of prompts) {
    if (!prompt.antiphonyPromptUri) continue;
    for (const member of party) {
      const targeted =
        prompt.audience.length === 0 ||
        prompt.audience.some((uri) => uri === `at://${member.id}` || uri === `at://${member.player}`);
      if (!targeted) continue;
      await ingestReplies(svc, {
        campaignId: input.campaignId,
        characterId: member.id,
        antiphonyPromptUri: prompt.antiphonyPromptUri,
        intent: prompt.intent ?? "story",
      });
      synced.add(member.id);
    }
  }

  return { promptsChecked: prompts.length, charactersSynced: synced.size };
}

function dedupe<T>(xs: T[]): T[] {
  return [...new Set(xs)];
}


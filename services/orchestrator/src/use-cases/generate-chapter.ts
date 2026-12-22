import {
  abilityCheck,
  campaignSpace,
  isFailure,
  modifierFor,
  newMasterSeed,
  openBehavior,
  playSeat,
  type CampaignAction,
  type Chapter,
  type ChapterBeat,
  type CharacterStateEvent,
  type PlayedSheet,
  type ReadinessThresholds,
  type RollLogEntry,
} from "@bardcast/domain";
import type { CoreServices, NarrativeCharacter } from "../ports/index.js";
import { commitChapterActions } from "./actions.js";
import { checkReadiness } from "./check-readiness.js";
import { resolveCharacterVoice, usableVoiceRef } from "./voice.js";

export interface GenerateChapterInput {
  campaignId: string;
  characterIds: string[];
  directorNote?: string;
  /** Optional readiness gate override (e.g. lower thresholds during a closed playtest). */
  thresholds?: ReadinessThresholds;
}

export class NotReadyError extends Error {
  constructor(readonly blocking: { characterId: string; nextFocus: unknown }[]) {
    super("Party is not ready to generate a chapter.");
    this.name = "NotReadyError";
  }
}

/**
 * Step 4 of the loop: generate a chapter. Enforces the readiness gate, then
 * walks the pipeline — writing → resolve → rendering → ready — persisting the
 * Chapter at each transition so the DM sees "audio is processing" (status
 * writing|rendering) and then the finished audio. Commits resolved mechanical
 * actions to the campaign action log once the chapter is ready, and emits
 * character.stateEvent beats as a side effect (the derived, backdated arc).
 *
 * Returned `events` are the beats to project into stateEvent records.
 */
export async function generateChapter(
  svc: CoreServices,
  input: GenerateChapterInput,
): Promise<{ chapter: Chapter; chapterId: string; events: CharacterStateEvent[] }> {
  const readiness = await checkReadiness(svc, {
    campaignId: input.campaignId,
    characterIds: input.characterIds,
    ...(input.thresholds ? { thresholds: input.thresholds } : {}),
  });
  if (!readiness.ready) throw new NotReadyError(readiness.blocking);

  const campaign = await svc.store.getCampaign(input.campaignId);
  if (!campaign) throw new Error(`Unknown campaign ${input.campaignId}`);

  const prior = await svc.store.listChapters(input.campaignId);
  const index = prior.length + 1;
  const chapterId = `chapter.${input.campaignId}.${index}`;
  const now = () => svc.clock().toISOString();

  // Assemble the ready party for the writer.
  const characters: NarrativeCharacter[] = [];
  const playedByCharacter = new Map<string, PlayedSheet | null>();
  const voiceRefs: Record<string, string> = {};
  for (const id of input.characterIds) {
    const profile = await svc.store.getCharacter(id);
    if (!profile) continue;
    const [seat, behavior, voice, rpgActor] = await Promise.all([
      svc.store.getSeat(input.campaignId, id),
      svc.store.getBehavior(id),
      resolveCharacterVoice(svc, id),
      svc.rpgActor && profile.player
        ? svc.rpgActor.readActor(profile.player as `did:${string}`).catch(() => null)
        : Promise.resolve(null),
    ]);
    const keepsakes = rpgActor?.equipment.filter((item) => item.verified);
    characters.push({
      id,
      profile,
      seat,
      // The whole party hears the chapter, so the writer never sees what was said only to
      // the DM. TODO(bardcast): let the DM reveal a secret (docs/behavior-model-and-secrets.md §5.3).
      behavior: behavior && openBehavior(behavior),
      ...(keepsakes && keepsakes.length > 0 ? { keepsakes } : {}),
    });
    playedByCharacter.set(id, seat ? playSeat(seat) : null);
    const voiceRef = usableVoiceRef(voice);
    if (voiceRef) voiceRefs[id] = voiceRef;
  }

  // If the DM linked a narrator voice clone, let ElevenLabs narrate in it.
  const dmVoice = await svc.store.getVoice(campaign.dm);
  const narratorVoiceRef = usableVoiceRef(dmVoice);

  // --- writing ---
  const seed = newMasterSeed();
  let chapter: Chapter = {
    campaign: `at://${input.campaignId}`,
    index,
    title: `Chapter ${index}`,
    script: [],
    status: "writing",
    seed,
    rollLog: [],
    beats: [],
    createdAt: now(),
  };
  await svc.store.putChapter(chapterId, chapter);

  const written = await svc.narrative.writeChapter({
    campaign,
    characters,
    priorChapters: prior.map((c) => c.transcript ?? "").filter(Boolean),
    ...(input.directorNote !== undefined ? { directorNote: input.directorNote } : {}),
  });

  // --- resolve ---
  // Deterministically resolve proposed checks against the chapter's master seed
  // using each character's played sheet modifier. Actions are staged here and
  // committed to the campaign log only after the chapter reaches `ready`.
  const rollLog: RollLogEntry[] = [];
  const chapterBeats: ChapterBeat[] = [];
  const pendingActions: Array<Omit<CampaignAction, "campaign" | "chapter" | "createdAt">> = [];

  for (const [beatIndex, check] of (written.checks ?? []).entries()) {
    const played = playedByCharacter.get(check.characterId) ?? null;
    const modifier = modifierFor(played, check.ability);
    const label = `${check.characterId}: ${check.label}`;
    const roll = abilityCheck({
      masterSeed: seed,
      label,
      dc: check.dc,
      modifier,
      ability: check.ability,
      ...(check.mode !== undefined ? { mode: check.mode } : {}),
    });
    rollLog.push(roll);
    chapterBeats.push({
      index: beatIndex,
      summary: label,
      decisionNode: check.decisionNode ?? false,
      outcome: roll.outcome,
      createdAt: now(),
    });
    pendingActions.push({
      beat: beatIndex,
      actor: `at://${check.characterId}`,
      kind: check.kind ?? "check",
      label,
      roll,
      effects: isFailure(roll.outcome) ? (check.onFailure ?? []) : (check.onSuccess ?? []),
    });
  }

  for (const action of written.actions ?? []) {
    pendingActions.push(action);
  }

  // --- rendering ---
  chapter = {
    ...chapter,
    title: written.title,
    transcript: written.transcript,
    script: written.script ?? [],
    rollLog,
    beats: chapterBeats,
    ...(written.storyDate !== undefined ? { storyDate: written.storyDate } : {}),
    status: "rendering",
  };
  await svc.store.putChapter(chapterId, chapter);

  const rendered = await svc.audio.render({
    transcript: written.transcript,
    script: written.script,
    voices: voiceRefs,
    ...(narratorVoiceRef ? { narratorVoiceRef } : {}),
    campaignId: input.campaignId,
    chapterId,
  });

  // Publish finished episode audio into the campaign's Antiphony space so
  // `/your-data`'s "for the party only" promise holds for episodes too.
  // Chapters belong to the table (authority), not an individual player.
  let antiphonyPostUri: string | undefined;
  if (rendered.bytes && rendered.bytes.byteLength > 0) {
    try {
      const space = campaignSpace(input.campaignId);
      await svc.antiphony.ensureSpace(space);
      const posted = await svc.antiphony.createPrompt({
        title: written.title,
        ...(written.storyDate !== undefined ? { scene: written.storyDate } : {}),
        audio: new Blob([rendered.bytes.slice().buffer], { type: "audio/mpeg" }),
        actingDid: campaign.dm as `did:${string}`,
        space,
        spaceAuthor: "authority",
      });
      antiphonyPostUri = posted.uri;
    } catch (err) {
      console.warn(`[generate-chapter] could not publish episode to Antiphony space:`, err);
    }
  }

  // --- ready ---
  chapter = {
    ...chapter,
    audioRef: rendered.audioRef,
    ...(antiphonyPostUri !== undefined ? { antiphonyPostUri } : {}),
    status: "ready",
  };
  await svc.store.putChapter(chapterId, chapter);

  // Actions land on the append-only campaign log only once the chapter is finished.
  if (pendingActions.length > 0) {
    await commitChapterActions(svc, {
      campaignId: input.campaignId,
      chapter: `at://${chapterId}`,
      actions: pendingActions,
    });
  }

  const events: CharacterStateEvent[] = written.beats.map((b) => ({
    subject: `at://${b.characterId}`,
    state: b.state,
    storyDate: b.storyDate,
    chapterRef: `at://${chapterId}`,
    createdAt: now(),
  }));

  // The chapter is told whether or not anyone's phone rings.
  try {
    await svc.engagement.announceEpisode({
      campaignTitle: campaign.title,
      title: chapter.title,
      url: `/campaigns/${encodeURIComponent(input.campaignId)}?episode=${chapter.index}`,
      audience: campaign.party.map((uri) => uri.replace(/^at:\/\//, "") as `did:${string}`).filter((did) => did !== campaign.dm),
    });
  } catch (err) {
    console.warn(`[generate-chapter] couldn't announce ${chapterId}:`, err);
  }

  return { chapter, chapterId, events };
}

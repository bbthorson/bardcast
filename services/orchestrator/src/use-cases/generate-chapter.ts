import {
  abilityCheck,
  campaignPath,
  campaignSpace,
  isFailure,
  modifierFor,
  newMasterSeed,
  openBehavior,
  playSeat,
  type Campaign,
  type Chapter,
  type ChapterBeat,
  type ChapterTiming,
  type ChapterVisibility,
  type CharacterStateEvent,
  type PlayedSheet,
  type ReadinessThresholds,
  type RollLogEntry,
  type ScriptLine,
  type StagedChapterAction,
} from "@bardcast/domain";
import type {
  CoreServices,
  NarrativeCharacter,
  PauseConfig,
  PlannedSegment,
  ProposedCheck,
  RenderPlan,
  ResolvedChapterCheck,
  RoundPromptInput,
} from "../ports/index.js";
import { commitChapterActions } from "./actions.js";
import { checkReadiness } from "./check-readiness.js";
import { partyOf } from "./seats.js";
import { resolveCharacterVoice, stockVoicesFor, usableVoiceRef } from "./voice.js";
import { learnFromPath, pathRounds, settlePath } from "./path.js";
import { repliesTo } from "./private-questions.js";
import { reportFailure } from "./failures.js";

/** Default silence cadence between spoken turns, paragraphs, and scene breaks. */
export const DEFAULT_CHAPTER_PAUSES: PauseConfig = {
  turnMs: 280,
  paragraphMs: 650,
  sceneBreakMs: 1400,
};

export interface DraftChapterScriptInput {
  campaignId: string;
  characterIds: string[];
  directorNote?: string;
  /** Optional readiness gate override (e.g. lower thresholds during a closed playtest). */
  thresholds?: ReadinessThresholds;
  /** Initial visibility of the chapter. Defaults to `"dm_draft"` when scripting separately. */
  visibility?: ChapterVisibility;
  /** Optional explicit prompt URIs to pull replies from for this chapter. */
  promptUris?: string[];
}

export interface RenderChapterAudioInput {
  campaignId: string;
  chapterId: string;
  characterIds?: string[];
  visibility?: ChapterVisibility;
  publishToAntiphony?: boolean;
}

export interface UpdateChapterScriptInput {
  campaignId: string;
  chapterId: string;
  title?: string;
  script?: ScriptLine[];
  visibility?: ChapterVisibility;
}

export type GenerateChapterInput = DraftChapterScriptInput;

export class NotReadyError extends Error {
  constructor(readonly blocking: { characterId: string; nextFocus: unknown }[]) {
    super("Party is not ready to generate a chapter.");
    this.name = "NotReadyError";
  }
}

export class ChapterError extends Error {
  constructor(
    readonly code: "not_found" | "conflict",
    message: string,
  ) {
    super(message);
    this.name = "ChapterError";
  }
}

/** Format a structured script as readable Markdown for transcripts and dry-run fallback. */
export function renderTranscriptFromScript(
  script: readonly ScriptLine[],
  nameById: Record<string, string>,
): string {
  return script
    .map((line) => {
      if (line.spoken === false) {
        const trimmed = line.text.trim();
        return /^(-{3,}|\*{3,}|(?:\*\s+){2,}\*)$/.test(trimmed) ? "---" : `*${trimmed}*`;
      }
      const label = line.speaker === "narrator" ? "Narrator" : (nameById[line.speaker] ?? line.speaker);
      const dir = line.direction?.trim() ? ` [${line.direction.trim()}]` : "";
      return `**${label}:**${dir} ${line.text.trim()}`;
    })
    .join("\n\n");
}

function estimateSecondsFromPlan(plan: RenderPlan): number {
  const speechSeconds = plan.totalCharacters / 15;
  const pauseMs = plan.segments.reduce((sum, s) => sum + s.pauseAfterMs, 0);
  return Math.max(1, Math.round(speechSeconds + pauseMs / 1000));
}

async function computeRenderPlan(
  svc: CoreServices,
  input: {
    transcript: string;
    script: ScriptLine[];
    voices: Record<string, string>;
    narratorVoiceRef?: string;
  },
): Promise<RenderPlan> {
  if (svc.audio.plan) {
    return svc.audio.plan({
      transcript: input.transcript,
      script: input.script,
      voices: input.voices,
      ...(input.narratorVoiceRef ? { narratorVoiceRef: input.narratorVoiceRef } : {}),
      pauses: DEFAULT_CHAPTER_PAUSES,
      stripDialogueQuotes: true,
    });
  }

  const lines: ScriptLine[] =
    input.script.length > 0 ? input.script : [{ speaker: "narrator", text: input.transcript }];
  const segments: PlannedSegment[] = [];
  const bySpeaker: RenderPlan["bySpeaker"] = {};
  let spokenCount = 0;
  let totalCharacters = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const spoken = line.spoken !== false && line.text.trim().length > 0;
    const text = spoken ? line.text.trim() : "";
    const pauseAfterMs = line.pauseAfterMs ?? (spoken ? (DEFAULT_CHAPTER_PAUSES.turnMs ?? 0) : 0);
    const voiceId = spoken ? (input.voices[line.speaker] ?? (line.speaker === "narrator" ? input.narratorVoiceRef : undefined)) : undefined;

    if (spoken) {
      spokenCount++;
      totalCharacters += text.length;
      const bucket = bySpeaker[line.speaker] ?? { segments: 0, characters: 0, ...(voiceId ? { voiceId } : {}) };
      bucket.segments++;
      bucket.characters += text.length;
      bySpeaker[line.speaker] = bucket;
    }

    segments.push({
      index: i,
      speaker: line.speaker,
      ...(line.paragraph !== undefined ? { paragraph: line.paragraph } : {}),
      spoken,
      ...(voiceId ? { voiceId } : {}),
      rawText: line.text,
      preparedText: text,
      characterCount: text.length,
      pauseAfterMs,
    });
  }

  return { segments, spokenCount, totalCharacters, bySpeaker };
}

/**
 * Gather this round's **party-open** DM prompts and recorded reply transcripts
 * from Antiphony, and what the characters said on the path. Prompts whispered to one player or answered privately to the
 * DM (`heardBy !== "party"`) are strictly excluded so secrets never leak into
 * a chapter script (docs/behavior-model-and-secrets.md §5.1).
 */
async function gatherRoundPrompts(
  svc: CoreServices,
  campaignId: string,
  dm: string,
  characters: NarrativeCharacter[],
  prior: Chapter[],
  promptUris?: string[],
): Promise<{ roundPrompts: RoundPromptInput[]; sourcePrompts: string[] }> {
  const allPrompts = await svc.store.listPrompts(campaignId);
  const openPublished = allPrompts.filter(
    (p) => Boolean(p.antiphonyPromptUri) && !p.whisperTo && p.heardBy === "party",
  );
  const onPath = await pathRounds(svc, { campaignId, characters, prior });

  let selected: typeof openPublished;
  if (promptUris && promptUris.length > 0) {
    const wanted = new Set(promptUris);
    selected = openPublished.filter((p) => p.antiphonyPromptUri && wanted.has(p.antiphonyPromptUri));
  } else {
    const used = new Set(prior.flatMap((c) => c.sourcePrompts ?? []));
    const unused = openPublished.filter((p) => p.antiphonyPromptUri && !used.has(p.antiphonyPromptUri));
    // With nothing new at all, the last few again: a chapter needs something to go on.
    selected = unused.length > 0 || onPath.rounds.length > 0 ? unused : openPublished.slice(-3);
  }

  const charByDid = new Map<string, NarrativeCharacter>();
  for (const c of characters) {
    if (c.profile.player) charByDid.set(c.profile.player, c);
  }

  const roundPrompts: RoundPromptInput[] = [];
  const sourcePrompts: string[] = [];

  for (const prompt of selected) {
    const uri = prompt.antiphonyPromptUri!;
    sourcePrompts.push(uri);
    const replies: RoundPromptInput["replies"] = [];
    try {
      const fetched = await repliesTo(svc, { campaignId, prompt, dm });
      for (const reply of fetched) {
        const transcript = reply.transcript?.trim();
        if (!transcript) continue;
        const authorDid = reply.authorDid ?? reply.author;
        const matched =
          charByDid.get(authorDid) ??
          (characters.length === 1 && !characters[0]!.profile.player ? characters[0] : undefined);
        if (!matched) continue;
        replies.push({
          characterId: matched.id,
          characterName: matched.profile.displayName,
          transcript,
          replyUri: reply.uri,
          createdAt: reply.createdAt,
        });
      }
    } catch (err) {
      await reportFailure(svc, "recording", uri, err);
    }
    roundPrompts.push({
      title: prompt.title,
      ...(prompt.scene ? { scene: prompt.scene } : {}),
      intent: prompt.intent ?? "story",
      antiphonyPromptUri: uri,
      replies,
    });
  }

  return { roundPrompts: [...roundPrompts, ...onPath.rounds], sourcePrompts: [...sourcePrompts, ...onPath.sources] };
}

function clampNonLethalEffects(
  effects: StagedChapterAction["effects"],
  currentHp: number | null,
): StagedChapterAction["effects"] {
  if (currentHp === null) return effects;
  return effects.map((effect) => {
    if (effect.hitPoints === undefined || effect.hitPoints >= 0) return effect;
    if (currentHp + effect.hitPoints > 0) return effect;
    const clampedDelta = Math.min(0, 1 - currentHp);
    const conditionsAdded = effect.conditionsAdded.includes("battered")
      ? effect.conditionsAdded
      : [...effect.conditionsAdded, "battered"].slice(0, 8);
    return { ...effect, hitPoints: clampedDelta, conditionsAdded };
  });
}

function resolveProposedChecks(
  checks: ProposedCheck[],
  playedByCharacter: Map<string, PlayedSheet | null>,
  currentHpByCharacter: Map<string, number | null>,
  seed: number,
  now: () => string,
): {
  rollLog: RollLogEntry[];
  chapterBeats: ChapterBeat[];
  pendingActions: StagedChapterAction[];
  resolvedChecks: ResolvedChapterCheck[];
} {
  const rollLog: RollLogEntry[] = [];
  const chapterBeats: ChapterBeat[] = [];
  const pendingActions: StagedChapterAction[] = [];
  const resolvedChecks: ResolvedChapterCheck[] = [];

  for (const [beatIndex, check] of checks.entries()) {
    const played = playedByCharacter.get(check.characterId) ?? null;
    const currentHp = currentHpByCharacter.get(check.characterId) ?? null;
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
    const rawEffects = isFailure(roll.outcome) ? (check.onFailure ?? []) : (check.onSuccess ?? []);
    const effects = isFailure(roll.outcome) ? clampNonLethalEffects(rawEffects, currentHp) : rawEffects;
    rollLog.push(roll);
    resolvedChecks.push({ check, roll });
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
      effects,
    });
  }

  return { rollLog, chapterBeats, pendingActions, resolvedChecks };
}

async function resolveVoicesForChapter(
  svc: CoreServices,
  campaignId: string,
  campaign: Campaign,
  script: readonly ScriptLine[],
  characterIds?: string[],
): Promise<{ voiceRefs: Record<string, string>; narratorVoiceRef?: string; nameById: Record<string, string> }> {
  const party = await partyOf(svc, campaignId);
  const ids = new Set<string>(characterIds ?? []);
  for (const member of party) ids.add(member.id);
  for (const line of script) {
    if (line.spoken !== false && line.speaker && line.speaker !== "narrator") {
      ids.add(line.speaker);
    }
  }

  // Somebody who has left may still be in a script written before: named, but never in their own voice.
  const here = new Set(party.map((m) => m.id));
  const voiceRefs: Record<string, string> = {};
  const nameById: Record<string, string> = {};
  await Promise.all(
    [...ids].map(async (id) => {
      const [profile, voice] = await Promise.all([
        svc.store.getCharacter(id),
        resolveCharacterVoice(svc, id),
      ]);
      if (profile?.displayName) nameById[id] = profile.displayName;
      const ref = usableVoiceRef(voice);
      if (ref && here.has(id)) voiceRefs[id] = ref;
    }),
  );

  // The party first, in the order they joined, so a character keeps the voice it had in the last episode.
  const inOrder = [...new Set([...party.map((m) => m.id), ...[...ids].sort()])];
  Object.assign(voiceRefs, stockVoicesFor(inOrder, voiceRefs, svc.audio.stockVoices ?? []));

  const dmVoice = await svc.store.getVoice(campaign.dm);
  const narratorVoiceRef = usableVoiceRef(dmVoice);
  return { voiceRefs, ...(narratorVoiceRef ? { narratorVoiceRef } : {}), nameById };
}

async function announceEpisodeIfVisible(
  svc: CoreServices,
  campaignId: string,
  campaign: Campaign,
  chapter: Chapter,
): Promise<void> {
  if (chapter.status !== "ready" || chapter.visibility === "dm_draft") return;
  const url = campaignPath(campaignId, { episode: chapter.index });
  try {
    // Voicing takes minutes, and the campaign may have been deleted meanwhile.
    if (!(await svc.store.getCampaign(campaignId))) return;
    await svc.engagement.notify({
      about: "episode",
      ref: url,
      campaignTitle: campaign.title,
      title: chapter.title,
      url,
      audience: campaign.party
        .map((uri) => uri.replace(/^at:\/\//, "") as `did:${string}`)
        .filter((did) => did !== campaign.dm),
    });
  } catch (err) {
    await reportFailure(svc, "alerts", `chapter.${campaignId}.${chapter.index}`, err);
  }
}

async function findChapterOrThrow(
  svc: CoreServices,
  campaignId: string,
  chapterId: string,
): Promise<{ campaign: Campaign; chapter: Chapter }> {
  const campaign = await svc.store.getCampaign(campaignId);
  if (!campaign) throw new ChapterError("not_found", `Unknown campaign ${campaignId}`);
  const chapters = await svc.store.listChapters(campaignId);
  const chapter = chapters.find((ch) => `chapter.${campaignId}.${ch.index}` === chapterId);
  if (!chapter) throw new ChapterError("not_found", `Chapter ${chapterId} not found.`);
  return { campaign, chapter };
}

/**
 * Step 4a of the loop: plan, resolve SRD dice, and write the speaker-tagged
 * chapter script without calling ElevenLabs yet. Saves the chapter at
 * `script_ready` with staged `pendingActions` and returns a dry-run render plan
 * so the DM can inspect/edit the script and see character cost before rendering.
 */
export async function draftChapterScript(
  svc: CoreServices,
  input: DraftChapterScriptInput,
): Promise<{ chapter: Chapter; chapterId: string; events: CharacterStateEvent[]; renderPlan: RenderPlan }> {
  // Whatever they've said on the path since the last one is in this one, and the characters are who it shows them to be.
  await settlePath(svc, input.campaignId);
  await learnFromPath(svc, input.campaignId);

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
  const visibility: ChapterVisibility = input.visibility ?? "dm_draft";

  const characters: NarrativeCharacter[] = [];
  const playedByCharacter = new Map<string, PlayedSheet | null>();
  const currentHpByCharacter = new Map<string, number | null>();
  for (const id of input.characterIds) {
    const profile = await svc.store.getCharacter(id);
    if (!profile) continue;
    const [seat, behavior, rpgActor] = await Promise.all([
      svc.store.getSeat(input.campaignId, id),
      svc.store.getBehavior(id),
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
    const played = seat ? playSeat(seat) : null;
    playedByCharacter.set(id, played);
    currentHpByCharacter.set(id, seat?.state?.hitPoints ?? played?.maxHitPoints ?? null);
  }

  const { roundPrompts, sourcePrompts } = await gatherRoundPrompts(
    svc,
    input.campaignId,
    campaign.dm,
    characters,
    prior,
    input.promptUris,
  );

  const seed = newMasterSeed();
  let chapter: Chapter = {
    campaign: `at://${input.campaignId}`,
    index,
    title: `Chapter ${index}`,
    script: [],
    status: "writing",
    workStartedAt: now(),
    visibility,
    ...(sourcePrompts.length > 0 ? { sourcePrompts } : {}),
    seed,
    rollLog: [],
    beats: [],
    createdAt: now(),
  };
  await svc.store.putChapter(chapterId, chapter);

  const priorTranscripts = prior.map((c) => c.transcript ?? "").filter(Boolean);
  let title: string;
  let transcript: string;
  let script: ScriptLine[];
  let storyDate: string | undefined;
  let rollLog: RollLogEntry[];
  let chapterBeats: ChapterBeat[];
  let pendingActions: StagedChapterAction[];
  let eventBeats: Array<{ characterId: string; state: string; storyDate: string }>;

  try {
    if (svc.narrative.planChapter) {
      // Two-stage: Plan -> Resolve SRD dice -> Draft script matching outcomes.
      const plan = await svc.narrative.planChapter({
        campaign,
        characters,
        priorChapters: priorTranscripts,
        ...(roundPrompts.length > 0 ? { roundPrompts } : {}),
        ...(input.directorNote !== undefined ? { directorNote: input.directorNote } : {}),
      });
      const resolved = resolveProposedChecks(plan.checks ?? [], playedByCharacter, currentHpByCharacter, seed, now);
      const written = await svc.narrative.writeChapter({
        campaign,
        characters,
        priorChapters: priorTranscripts,
        ...(roundPrompts.length > 0 ? { roundPrompts } : {}),
        ...(input.directorNote !== undefined ? { directorNote: input.directorNote } : {}),
        seed,
        plan,
        resolvedChecks: resolved.resolvedChecks,
      });
      title = written.title;
      transcript = written.transcript;
      script = written.script ?? [];
      storyDate = written.storyDate ?? plan.storyDate;
      rollLog = resolved.rollLog;
      chapterBeats = resolved.chapterBeats;
      pendingActions = [...resolved.pendingActions, ...(plan.actions ?? written.actions ?? [])];
      eventBeats = written.beats.length > 0 ? written.beats : plan.beats;
    } else {
      // Single-stage fallback (e.g. StubNarrativeWriter or minimal test writers).
      const written = await svc.narrative.writeChapter({
        campaign,
        characters,
        priorChapters: priorTranscripts,
        ...(roundPrompts.length > 0 ? { roundPrompts } : {}),
        ...(input.directorNote !== undefined ? { directorNote: input.directorNote } : {}),
        seed,
      });
      const resolved = resolveProposedChecks(written.checks ?? [], playedByCharacter, currentHpByCharacter, seed, now);
      title = written.title;
      transcript = written.transcript;
      script = written.script ?? [];
      storyDate = written.storyDate;
      rollLog = resolved.rollLog;
      chapterBeats = resolved.chapterBeats;
      pendingActions = [...resolved.pendingActions, ...(written.actions ?? [])];
      eventBeats = written.beats;
    }
  } catch (err) {
    await svc.store.putChapter(chapterId, { ...chapter, status: "failed" });
    await reportFailure(svc, "chapter", chapterId, err);
    throw err;
  }

  const { voiceRefs, narratorVoiceRef } = await resolveVoicesForChapter(svc, input.campaignId, campaign, script, input.characterIds);
  const renderPlan = await computeRenderPlan(svc, {
    transcript,
    script,
    voices: voiceRefs,
    ...(narratorVoiceRef ? { narratorVoiceRef } : {}),
  });

  chapter = {
    ...chapter,
    title,
    transcript,
    script,
    rollLog,
    beats: chapterBeats,
    pendingActions,
    ...(storyDate !== undefined ? { storyDate } : {}),
    status: "script_ready",
  };
  await svc.store.putChapter(chapterId, chapter);

  const events: CharacterStateEvent[] = eventBeats.map((b) => ({
    subject: `at://${b.characterId}`,
    state: b.state,
    storyDate: b.storyDate,
    chapterRef: `at://${chapterId}`,
    createdAt: now(),
  }));

  return { chapter, chapterId, events, renderPlan };
}

/**
 * Update a chapter's title, speaker-tagged script, or visibility (`dm_draft` <-> `party`).
 * Promoting an already-`ready` chapter from `dm_draft` to `party` announces it to the party.
 */
export async function updateChapterScript(
  svc: CoreServices,
  input: UpdateChapterScriptInput,
): Promise<{ chapter: Chapter; chapterId: string; renderPlan: RenderPlan }> {
  const { campaign, chapter: existing } = await findChapterOrThrow(svc, input.campaignId, input.chapterId);
  if (existing.status === "writing" || existing.status === "rendering") {
    throw new ChapterError("conflict", "Cannot edit a chapter while it is being processed.");
  }

  const { voiceRefs, narratorVoiceRef, nameById } = await resolveVoicesForChapter(
    svc,
    input.campaignId,
    campaign,
    input.script ?? existing.script,
  );

  const nextScript = input.script ?? existing.script;
  const nextTranscript = input.script
    ? renderTranscriptFromScript(nextScript, nameById)
    : (existing.transcript ?? renderTranscriptFromScript(nextScript, nameById));
  const nextVisibility = input.visibility ?? existing.visibility;
  const wasDraft = existing.visibility === "dm_draft";

  const updated: Chapter = {
    ...existing,
    ...(input.title !== undefined ? { title: input.title } : {}),
    script: nextScript,
    transcript: nextTranscript,
    ...(nextVisibility !== undefined ? { visibility: nextVisibility } : {}),
  };
  await svc.store.putChapter(input.chapterId, updated);

  if (wasDraft && nextVisibility === "party" && updated.status === "ready") {
    await announceEpisodeIfVisible(svc, input.campaignId, campaign, updated);
  }

  const renderPlan = await computeRenderPlan(svc, {
    transcript: nextTranscript,
    script: nextScript,
    voices: voiceRefs,
    ...(narratorVoiceRef ? { narratorVoiceRef } : {}),
  });

  return { chapter: updated, chapterId: input.chapterId, renderPlan };
}

/** Dry-run render plan for an existing chapter (zero ElevenLabs calls). */
export async function planChapterRender(
  svc: CoreServices,
  input: { campaignId: string; chapterId: string; characterIds?: string[] },
): Promise<{ chapterId: string; renderPlan: RenderPlan; estimatedSeconds: number }> {
  const { campaign, chapter } = await findChapterOrThrow(svc, input.campaignId, input.chapterId);
  const { voiceRefs, narratorVoiceRef } = await resolveVoicesForChapter(
    svc,
    input.campaignId,
    campaign,
    chapter.script,
    input.characterIds,
  );
  const renderPlan = await computeRenderPlan(svc, {
    transcript: chapter.transcript ?? "",
    script: chapter.script,
    voices: voiceRefs,
    ...(narratorVoiceRef ? { narratorVoiceRef } : {}),
  });
  return {
    chapterId: input.chapterId,
    renderPlan,
    estimatedSeconds: estimateSecondsFromPlan(renderPlan),
  };
}

/**
 * Step 4b of the loop: synthesize multi-voice MP3 audio for an already-scripted
 * chapter, persist exact duration + timings, optionally publish into the
 * campaign's Antiphony space, commit staged `pendingActions` once, and announce
 * if visible to the party.
 */
export async function renderChapterAudio(
  svc: CoreServices,
  input: RenderChapterAudioInput,
): Promise<{ chapter: Chapter; chapterId: string }> {
  const { campaign, chapter: existing } = await findChapterOrThrow(svc, input.campaignId, input.chapterId);
  if (existing.status === "writing" || existing.status === "rendering") {
    throw new ChapterError("conflict", "Chapter is already being processed.");
  }
  const hasScript = existing.script.length > 0;
  const hasTranscript = Boolean(existing.transcript?.trim());
  if (!hasScript && !hasTranscript) {
    throw new ChapterError("conflict", "Chapter has no script or transcript to render.");
  }

  const { voiceRefs, narratorVoiceRef } = await resolveVoicesForChapter(
    svc,
    input.campaignId,
    campaign,
    existing.script,
    input.characterIds,
  );

  const effectiveVisibility: ChapterVisibility = input.visibility ?? existing.visibility ?? "dm_draft";
  const rendering: Chapter = {
    ...existing,
    visibility: effectiveVisibility,
    status: "rendering",
    workStartedAt: svc.clock().toISOString(),
  };
  await svc.store.putChapter(input.chapterId, rendering);

  let rendered;
  try {
    rendered = await svc.audio.render({
      transcript: existing.transcript ?? "",
      ...(hasScript ? { script: existing.script } : {}),
      voices: voiceRefs,
      ...(narratorVoiceRef ? { narratorVoiceRef } : {}),
      campaignId: input.campaignId,
      chapterId: input.chapterId,
      pauses: DEFAULT_CHAPTER_PAUSES,
      stripDialogueQuotes: true,
    });
  } catch (err) {
    await svc.store.putChapter(input.chapterId, {
      ...existing,
      status: hasScript || hasTranscript ? "script_ready" : "failed",
    });
    await reportFailure(svc, "voicing", input.chapterId, err);
    throw err;
  }

  const shouldPublishToAntiphony = input.publishToAntiphony ?? effectiveVisibility !== "dm_draft";
  let antiphonyPostUri = existing.antiphonyPostUri;
  if (shouldPublishToAntiphony && rendered.bytes && rendered.bytes.byteLength > 0) {
    try {
      const space = campaignSpace(input.campaignId);
      await svc.antiphony.ensureSpace(space);
      const posted = await svc.antiphony.createPrompt({
        title: existing.title,
        ...(existing.storyDate !== undefined ? { scene: existing.storyDate } : {}),
        audio: new Blob([rendered.bytes.slice().buffer], { type: "audio/mpeg" }),
        actingDid: campaign.dm as `did:${string}`,
        space,
        spaceAuthor: "authority",
      });
      antiphonyPostUri = posted.uri;
    } catch (err) {
      await reportFailure(svc, "recording", input.chapterId, err);
    }
  }

  const timings: ChapterTiming[] | undefined = rendered.timings?.map((t) => ({
    index: t.index,
    speaker: t.speaker,
    ...(t.paragraph !== undefined ? { paragraph: t.paragraph } : {}),
    spoken: t.spoken,
    startMs: t.startMs,
    endMs: t.endMs,
    ...(t.characterCount !== undefined ? { characterCount: t.characterCount } : {}),
  }));

  const stagedActions = existing.pendingActions ?? [];
  const { pendingActions: _cleared, ...withoutPending } = rendering;
  const ready: Chapter = {
    ...withoutPending,
    audioRef: rendered.audioRef,
    ...(rendered.durationMs !== undefined ? { durationMs: rendered.durationMs } : {}),
    ...(timings ? { timings } : {}),
    ...(antiphonyPostUri !== undefined ? { antiphonyPostUri } : {}),
    visibility: effectiveVisibility,
    status: "ready",
  };
  await svc.store.putChapter(input.chapterId, ready);

  // Actions land on the append-only campaign log only once the chapter finishes rendering,
  // and `pendingActions` is cleared so re-rendering audio never double-commits them.
  if (stagedActions.length > 0) {
    await commitChapterActions(svc, {
      campaignId: input.campaignId,
      chapter: `at://${input.chapterId}`,
      actions: stagedActions,
    });
  }

  await announceEpisodeIfVisible(svc, input.campaignId, campaign, ready);

  return { chapter: ready, chapterId: input.chapterId };
}

/**
 * Full Step 4 pipeline (kept for backwards compatibility): scripts the chapter
 * and immediately renders its audio, releasing it to the party by default.
 */
export async function generateChapter(
  svc: CoreServices,
  input: GenerateChapterInput,
): Promise<{ chapter: Chapter; chapterId: string; events: CharacterStateEvent[] }> {
  const visibility: ChapterVisibility = input.visibility ?? "party";
  const drafted = await draftChapterScript(svc, { ...input, visibility });
  const rendered = await renderChapterAudio(svc, {
    campaignId: input.campaignId,
    chapterId: drafted.chapterId,
    characterIds: input.characterIds,
    visibility,
    publishToAntiphony: visibility !== "dm_draft",
  });
  return { chapter: rendered.chapter, chapterId: rendered.chapterId, events: drafted.events };
}

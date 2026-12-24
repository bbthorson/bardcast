import {
  playSeat,
  type Campaign,
  type ScriptLine as DomainScriptLine,
} from "@bardcast/domain";
import {
  characterSlug,
  clefWireIds,
  openMemoryUniverse,
  type DecisionScorer,
  type SceneSpec,
  type ScoredAnswer,
  type ScriptLine as PinakesScriptLine,
  type Universe,
} from "@bbthorson/pinakes";
import type {
  DecisionAnswer,
  DecisionModel,
  DecisionQuestion as BardcastDecisionQuestion,
} from "../../ports/decision-model.js";
import type {
  ChapterPlan,
  NarrativeCharacter,
  PlannedNpc,
  ResolvedChapterCheck,
  RoundPromptInput,
} from "../../ports/narrative-writer.js";
import { NARRATOR_PERSONALITY, NARRATOR_RULES } from "./narrator-style.js";

const STORY_DIR = "01_campaign";
const WRITING_GUIDE_PATH = "codex/writing-guide.md";
const MUSIC_CUE_RE = /^\s*\[music:\s*([a-z0-9_-]+)\s*\]\s*$/i;
const MAX_ACTIVE_NPCS = 1;

/**
 * Deterministic synthetic ISO calendar date (`YYYY-MM-DD`) strictly for
 * Pinakes' `asOf` chapter horizon. Bardcast's in-world fantasy `storyDate`
 * stays a plain string on `Chapter`.
 */
export function syntheticStoryDate(chapterIndex: number): string {
  const baseMs = Date.UTC(2026, 0, 1);
  const clamped = Math.max(0, Math.floor(chapterIndex));
  return new Date(baseMs + clamped * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Adapt Bardcast's `DecisionModel` port (Workers AI Clef in prod, Stub offline)
 * to Pinakes' `DecisionScorer` interface so Scene Mode can score reactive NPC
 * moves without bypassing our ports & adapters boundary.
 */
export function createPinakesDecisionScorer(decisions: DecisionModel): DecisionScorer {
  return {
    name: "bardcast-decision-model",
    async score(request) {
      if (request.questions.length === 0) return [];
      const wireIds = clefWireIds(request.questions);
      const questions: Record<string, BardcastDecisionQuestion> = {};
      const meta: Array<{
        originalId: string;
        wireId: string;
        type: (typeof request.questions)[number]["type"];
        options: string[];
        scaleStart?: number;
      }> = [];

      for (let i = 0; i < request.questions.length; i++) {
        const q = request.questions[i]!;
        const wireId = wireIds[i]!;
        if (q.type === "binary") {
          const options = q.options?.length ? q.options : ["yes", "no"];
          questions[wireId] = { type: "noul", instructions: q.prompt };
          meta.push({ originalId: q.id, wireId, type: q.type, options });
        } else if (q.type === "scale") {
          const [lo, hi] = q.scale ?? [1, 10];
          const options: string[] = [];
          for (let v = lo; v <= hi; v++) options.push(String(v));
          questions[wireId] = { type: "score", instructions: q.prompt, criteria: options };
          meta.push({ originalId: q.id, wireId, type: q.type, options, scaleStart: lo });
        } else {
          const options = q.options?.length ? q.options : ["A", "B"];
          const criteria = Object.fromEntries(options.map((opt) => [opt, opt]));
          questions[wireId] = { type: "choice", instructions: q.prompt, criteria };
          meta.push({ originalId: q.id, wireId, type: q.type, options });
        }
      }

      const rawAnswers = await decisions.decide({ state: request.context, questions });
      const out: ScoredAnswer[] = [];

      for (const m of meta) {
        const ans = rawAnswers[m.wireId] as DecisionAnswer | undefined;
        if (!ans) continue;
        if (ans.type === "noul") {
          const yesLabel = m.options[0] ?? "yes";
          const noLabel = m.options[1] ?? "no";
          const pYes = Math.max(0, Math.min(1, ans.noul));
          const probabilities = { [yesLabel]: pYes, [noLabel]: 1 - pYes };
          const topLabel = pYes >= 0.5 ? yesLabel : noLabel;
          out.push({
            id: m.originalId,
            probabilities,
            topLabel,
            topProbability: Math.max(pYes, 1 - pYes),
            raw: ans,
          });
        } else if (ans.type === "score") {
          const probabilities: Record<string, number> = {};
          for (const [k, p] of Object.entries(ans.probabilities)) {
            const idx = Number(k);
            const label = Number.isInteger(idx) && m.options[idx] !== undefined ? m.options[idx]! : k;
            probabilities[label] = Math.max(0, p);
          }
          const normalized = normalizeProbs(probabilities);
          const top = topOf(normalized);
          out.push({
            id: m.originalId,
            probabilities: normalized,
            expectedValue: (m.scaleStart ?? 0) + ans.score,
            ...(top.topLabel !== undefined ? { topLabel: top.topLabel, topProbability: top.topProbability } : {}),
            raw: ans,
          });
        } else {
          const normalized = normalizeProbs(ans.probabilities);
          const top = topOf(normalized);
          out.push({
            id: m.originalId,
            probabilities: normalized,
            topLabel: top.topLabel ?? ans.choice,
            topProbability: top.topProbability ?? ans.confidence,
            raw: ans,
          });
        }
      }

      return out;
    },
  };
}

function normalizeProbs(probs: Record<string, number>): Record<string, number> {
  const entries = Object.entries(probs).map(([k, v]) => [k, Math.max(0, Number(v) || 0)] as const);
  const sum = entries.reduce((acc, [, v]) => acc + v, 0);
  const out: Record<string, number> = {};
  if (sum <= 0) {
    const uniform = entries.length > 0 ? 1 / entries.length : 0;
    for (const [k] of entries) out[k] = uniform;
    return out;
  }
  for (const [k, v] of entries) out[k] = v / sum;
  return out;
}

function topOf(probs: Record<string, number>): { topLabel?: string; topProbability?: number } {
  let topLabel: string | undefined;
  let topProbability = -1;
  for (const [k, v] of Object.entries(probs)) {
    if (v > topProbability) {
      topProbability = v;
      topLabel = k;
    }
  }
  return topLabel !== undefined ? { topLabel, topProbability } : {};
}

function yamlStr(value: string): string {
  return JSON.stringify(value);
}

function safeEntitySlug(raw: string, fallback: string, used: Set<string>): string {
  const base = characterSlug(raw) || fallback;
  let slug = base;
  let i = 2;
  while (used.has(slug)) {
    slug = `${base}-${i++}`;
  }
  used.add(slug);
  return slug;
}

function uniqueDisplayName(raw: string, fallback: string, usedLower: Set<string>): string {
  const clean = raw.trim() || fallback;
  let candidate = clean;
  let i = 2;
  while (usedLower.has(candidate.toLowerCase())) {
    candidate = `${clean} ${i++}`;
  }
  usedLower.add(candidate.toLowerCase());
  return candidate;
}

function buildPcCodex(c: NarrativeCharacter, displayName: string): string {
  const profileLines = [`- Name: ${displayName}`];
  if (c.profile.pronouns) profileLines.push(`- Pronouns: ${c.profile.pronouns}`);
  if (c.profile.concept) profileLines.push(`- Concept: ${c.profile.concept}`);
  if (c.profile.drives?.length) profileLines.push(`- Drives: ${c.profile.drives.join("; ")}`);

  const voiceLines: string[] = [];
  const exemplars = (c.behavior?.exemplars ?? []).slice(-10);
  if (exemplars.length > 0) {
    for (const ex of exemplars) voiceLines.push(`- "${ex.replace(/\s+/g, " ").trim()}"`);
  } else {
    voiceLines.push("- Still establishing cadence from early replies.");
  }

  const tableLines: string[] = [];
  if (c.seat) {
    const played = playSeat(c.seat);
    if (played) {
      const hp = c.seat.state?.hitPoints ?? played.maxHitPoints;
      tableLines.push(
        `- Class: ${played.class} (level ${played.level}), HP ${hp}/${played.maxHitPoints}`,
      );
    }
    const traits = c.seat.traits.filter((t) => (t.confidence ?? 0) >= 60);
    if (traits.length > 0) {
      tableLines.push(`- Traits: ${traits.map((t) => (t.value ? `${t.name}=${t.value}` : t.name)).join(", ")}`);
    }
  }
  if (c.keepsakes?.length) {
    tableLines.push(`- Keepsakes: ${c.keepsakes.map((k) => k.title).join(", ")}`);
  }
  if (tableLines.length === 0) {
    tableLines.push("- No recorded seat history yet.");
  }

  return [
    `# ${displayName}`,
    "",
    "## Profile",
    ...profileLines,
    "",
    "## Voice & Behavior",
    ...voiceLines,
    "",
    "## At This Table",
    ...tableLines,
    "",
  ].join("\n");
}

function buildWritingGuide(campaign: Campaign, pcSpeakers: Array<{ id: string; name: string }>): string {
  const speakerLines = pcSpeakers.map((s) => `- \`${s.id}\` — ${s.name}`).join("\n");
  return [
    `# Bardcast Audio Script Guide — ${campaign.title}`,
    "",
    "You are writing one chapter of an actual-play RPG podcast made with friends.",
    "",
    "## Narrator voice",
    NARRATOR_PERSONALITY,
    "",
    NARRATOR_RULES,
    "- Never cite a dice roll, a DC or a prompt.",
    "",
    "## Who \"you\" is",
    "- The narrator is the DM, talking to the party in the present tense. Say who you mean, then speak to them: `Wren, the rope gives under your hand.` For everyone at once, `you all`.",
    "- Never narrate a player character in the third person or the past tense. NPCs are `he`, `she` or `they`, still in the present.",
    "- Where the request asks for a third-person-limited point of view, take it as a rule about whose thoughts you may tell, not about grammar.",
    "",
    "## Whose chapter it is",
    "- The point-of-view character is the only one whose thoughts the narrator may tell. That's all it means. They aren't the main character, and they don't get the most lines.",
    "- Every player character speaks, more than once, and does something that changes what happens.",
    "- Everyone else's thoughts are theirs. Let what they say and what we hear them do carry it.",
    "",
    "## Make it audible",
    "- Nobody can see this. Turn every physical tell into something a listener hears, or leave it out: a sound the narrator names in a few words, a line that breaks off, or a silence.",
    "- For a silence, set `pauseAfterMs` on the line before it: 600 to 1500. An ordinary gap between lines is about 300.",
    "- `direction` is only how a line sounds (`quietly`, `out of breath`). Never a gesture, a look or a stage direction.",
    "- Don't describe looks, expressions or gestures nobody would hear.",
    "",
    "## Pacing and arc",
    "- Treat the players' replies as fixed anchors, then expand far past them into a full chapter of 5–10 minutes (1,000–1,600 words of spoken narration and dialogue).",
    "- Build connective tissue, atmosphere, sensory grounding, and real consequences.",
    "- When there is a road journey or passage of time, insert one unspoken music cue line:",
    '  `{ "speaker": "narrator", "text": "[music: travel]", "spoken": false, "pauseAfterMs": 2500 }`',
    "- Use `---` with `spoken: false` for shorter scene breaks.",
    "",
    "## Speakers",
    "- Allowed spoken speaker IDs are ONLY `narrator` and these player characters:",
    speakerLines || "- (none)",
    "- All NPC dialogue is voiced by `narrator` with a `direction` note naming the NPC (for example: `as Maren, dryly`).",
    "- Omit quotation marks around spoken dialogue text.",
    "",
  ].join("\n");
}

export interface CampaignUniverseBuild {
  universe: Universe;
  pcEntries: Array<{ id: string; displayName: string }>;
  npcEntries: Array<{ name: string; role: string; knows?: string }>;
  asOf: string;
  chapterIndex: number;
  priorChaptersCount: number;
}

/**
 * Projects Bardcast's live campaign state into an in-memory Pinakes 2.6.0
 * universe so Scene Mode runs with full registry, codex horizon, and
 * prior-chapter continuity without touching the filesystem.
 */
export function buildCampaignUniverse(input: {
  campaign: Campaign;
  characters: NarrativeCharacter[];
  npcs?: PlannedNpc[];
  priorChapters: string[];
  model: string;
}): CampaignUniverseBuild {
  const usedSlugs = new Set<string>();
  const usedNames = new Set<string>();
  const pcEntries = input.characters.map((c, idx) => {
    const displayName = uniqueDisplayName(c.profile.displayName, `Character ${idx + 1}`, usedNames);
    const slug = safeEntitySlug(displayName, `pc-${idx + 1}`, usedSlugs);
    return { id: c.id, displayName, slug, char: c };
  });

  const npcEntries: Array<{ name: string; role: string; knows?: string; slug: string }> = [];
  for (const [idx, npc] of (input.npcs ?? []).slice(0, MAX_ACTIVE_NPCS).entries()) {
    const name = uniqueDisplayName(npc.name, `Traveler ${idx + 1}`, usedNames);
    const slug = safeEntitySlug(name, `npc-${idx + 1}`, usedSlugs);
    npcEntries.push({
      name,
      role: npc.role.trim() || "supporting character",
      ...(npc.knows?.trim() ? { knows: npc.knows.trim() } : {}),
      slug,
    });
  }

  const priorTrimmed = input.priorChapters.filter((p) => p.trim().length > 0);
  const priorCount = Math.min(2, priorTrimmed.length);
  const chapterIndex = priorTrimmed.length + 1;
  const asOf = syntheticStoryDate(chapterIndex);

  const files: Record<string, string> = {};

  files["pinakes.yaml"] = [
    "spec: 0.1",
    "project:",
    `  name: ${yamlStr(input.campaign.title)}`,
    '  nsid: "app.bardcast.campaign"',
    "paths:",
    '  registry: "codex/entities.yaml"',
    '  stories: "stories"',
    '  characters: "codex/characters"',
    '  output: "records"',
    "context:",
    '  affect: "off"',
    "  codex:",
    '    include: ["Profile", "Voice & Behavior", "At This Table"]',
    "probabilistic:",
    "  writer:",
    `    model: ${yamlStr(input.model)}`,
    '    effort: "low"',
    "    maxTokens: 4096",
    "    fallbacks: true",
    "  drafter:",
    `    model: ${yamlStr(input.model)}`,
    '    effort: "medium"',
    "    maxTokens: 16000",
    "    fallbacks: true",
    `    priorChapters: ${priorCount}`,
    "",
  ].join("\n");

  const registryLines: string[] = ["characters:"];
  for (const pc of pcEntries) {
    registryLines.push(
      `  - id: ${yamlStr(pc.id)}`,
      "    type: character",
      `    displayName: ${yamlStr(pc.displayName)}`,
      `    sourceFile: ${yamlStr(`codex/characters/${pc.slug}.md`)}`,
    );
    files[`codex/characters/${pc.slug}.md`] = buildPcCodex(pc.char, pc.displayName);
  }
  for (const npc of npcEntries) {
    registryLines.push(
      `  - id: ${yamlStr(`npc.${npc.slug}`)}`,
      "    type: character",
      `    displayName: ${yamlStr(npc.name)}`,
      `    sourceFile: ${yamlStr(`codex/characters/${npc.slug}.md`)}`,
    );
    files[`codex/characters/${npc.slug}.md`] = [
      `# ${npc.name}`,
      "",
      "## Profile",
      `- Name: ${npc.name}`,
      `- Role: ${npc.role}`,
      "",
    ].join("\n");
  }
  files["codex/entities.yaml"] = registryLines.join("\n") + "\n";

  files[WRITING_GUIDE_PATH] = buildWritingGuide(
    input.campaign,
    pcEntries.map((p) => ({ id: p.id, name: p.displayName })),
  );

  // Always present so `stories/01_campaign` exists in MemoryFS even on Chapter 1.
  // Pinakes' `chapterFiles()` skips `00_*` files when compiling/loading chapters.
  files[`stories/${STORY_DIR}/chapters/00_premise.md`] = [
    "---",
    "chapter: 0",
    'title: "Premise"',
    `date: ${yamlStr(syntheticStoryDate(0))}`,
    "---",
    input.campaign.premise?.trim() || input.campaign.title,
    "",
  ].join("\n");

  for (let i = 0; i < priorTrimmed.length; i++) {
    const chNum = i + 1;
    const padded = String(chNum).padStart(2, "0");
    const present = pcEntries.map((p) => yamlStr(p.displayName)).join(", ");
    files[`stories/${STORY_DIR}/chapters/${padded}_chapter.md`] = [
      "---",
      `chapter: ${chNum}`,
      `title: ${yamlStr(`Chapter ${chNum}`)}`,
      `date: ${yamlStr(syntheticStoryDate(chNum))}`,
      `characters_present: [${present}]`,
      "---",
      priorTrimmed[i]!.trim().slice(0, 8000),
      "",
    ].join("\n");
  }

  return {
    universe: openMemoryUniverse(files),
    pcEntries: pcEntries.map(({ id, displayName }) => ({ id, displayName })),
    npcEntries: npcEntries.map(({ name, role, knows }) => ({ name, role, ...(knows ? { knows } : {}) })),
    asOf,
    chapterIndex,
    priorChaptersCount: priorCount,
  };
}

function fallbackMoveFor(c: NarrativeCharacter, roundPrompts?: RoundPromptInput[]) {
  const reply = roundPrompts
    ?.flatMap((p) => p.replies)
    .find((r) => r.characterId === c.id && r.transcript.trim());
  const say = reply?.transcript.trim() || c.behavior?.exemplars?.at(-1)?.trim() || "We keep moving.";
  return {
    tactic: "Respond directly to the moment before them.",
    notice: "The mood of the party and the nearest threat.",
    say: say.slice(0, 600),
    holdBack: "What they fear most about what lies ahead.",
    physicalTell: "A buckle clinks as they check their gear.",
  };
}

function formatResolvedChecks(resolvedChecks?: ResolvedChapterCheck[]): string {
  if (!resolvedChecks || resolvedChecks.length === 0) return "";
  const lines = resolvedChecks.map(({ check, roll }) => {
    const mod = roll.modifier >= 0 ? `+${roll.modifier}` : String(roll.modifier);
    return `- ${check.label} (${check.ability} check, rolled ${roll.total} [${roll.d20}${mod}] vs DC ${roll.dc}): ${roll.outcome}. Narrate the fictional consequence naturally without citing dice numbers or DCs.`;
  });
  return `Resolved outcomes that MUST govern what happens in the script:\n${lines.join("\n")}`;
}

export function buildCampaignSceneSpec(input: {
  build: CampaignUniverseBuild;
  characters: NarrativeCharacter[];
  plan: ChapterPlan;
  model: string;
  roundPrompts?: RoundPromptInput[];
  directorNote?: string;
  resolvedChecks?: ResolvedChapterCheck[];
}): SceneSpec {
  const { build, characters, plan, model } = input;
  const pcById = new Map(build.pcEntries.map((p) => [p.id, p]));
  const moveById = new Map(plan.lockedMoves.map((m) => [m.characterId, m]));
  const pcNames = build.pcEntries.map((p) => p.displayName);

  const povEntry = pcById.get(plan.povCharacterId) ?? build.pcEntries[0]!;

  const intentParts: string[] = [plan.directorIntent.trim()];
  if (input.directorNote?.trim()) {
    intentParts.push(`DM steering note: ${input.directorNote.trim()}`);
  }
  const checksBlock = formatResolvedChecks(input.resolvedChecks);
  if (checksBlock) intentParts.push(checksBlock);
  intentParts.push(
    "Honor every player character's anchored choice and voice. Include at most one `[music: travel]` unspoken interlude line if the scene travels or skips time.",
  );

  const sceneCharacters: SceneSpec["characters"] = characters.map((c, idx) => {
    const entry = pcById.get(c.id) ?? build.pcEntries[idx]!;
    const planned = moveById.get(c.id);
    const lockedMove = planned
      ? {
          tactic: planned.tactic.trim() || "Respond to the scene.",
          notice: planned.notice.trim(),
          say: planned.say.trim() || "We go on.",
          holdBack: planned.holdBack.trim(),
          physicalTell: planned.physicalTell.trim(),
        }
      : fallbackMoveFor(c, input.roundPrompts);
    return {
      name: entry.displayName,
      presence: "in-room",
      lockedMove,
    };
  });

  // Reactive NPCs run in a later wave with `after: pcNames` so Pinakes' blind
  // move writer + DecisionScorer only sees the PCs' observable surface.
  for (const npc of build.npcEntries) {
    sceneCharacters.push({
      name: npc.name,
      presence: "in-room",
      ...(npc.knows ? { knows: npc.knows } : {}),
      ...(pcNames.length > 0 ? { after: pcNames } : {}),
    });
  }

  return {
    id: `chapter-${build.chapterIndex}`,
    story: STORY_DIR,
    chapter: build.chapterIndex,
    asOf: build.asOf,
    pov: povEntry.displayName,
    setup: plan.sceneSetup.trim() || "The party faces the next turn in their journey.",
    intent: intentParts.filter(Boolean).join("\n\n"),
    writingGuide: WRITING_GUIDE_PATH,
    characters: sceneCharacters,
    drafter: {
      format: "script",
      speakers: build.pcEntries.map((p) => ({ id: p.id, name: p.displayName })),
      model,
      effort: "medium",
      priorChapters: build.priorChaptersCount,
    },
  };
}

/**
 * Normalize Pinakes script lines into `@bardcast/domain` `ScriptLine[]`:
 * - Maps PC names/slugs/ids to canonical character IDs.
 * - Detects `[music: <cue>]` lines and stamps `spoken: false`, `musicCue`, and `pauseAfterMs`.
 * - Rewrites any unknown spoken speaker (e.g., NPCs) to `narrator` with a delivery `direction`
 *   so ElevenLabs voices them through the DM narrator instead of failing or dropping lines.
 */
export function normalizeScriptLines(
  lines: PinakesScriptLine[],
  characters: NarrativeCharacter[],
): DomainScriptLine[] {
  const speakerMap = new Map<string, string>();
  speakerMap.set("narrator", "narrator");
  for (const c of characters) {
    speakerMap.set(c.id.toLowerCase(), c.id);
    const name = c.profile.displayName.trim();
    if (name) {
      speakerMap.set(name.toLowerCase(), c.id);
      const slug = characterSlug(name);
      if (slug) speakerMap.set(slug, c.id);
    }
  }

  const out: DomainScriptLine[] = [];
  for (const line of lines) {
    const rawText = line.text.trim().slice(0, 10000);
    if (!rawText) continue;

    const musicMatch = MUSIC_CUE_RE.exec(rawText);
    if (musicMatch) {
      const cue = musicMatch[1]!.toLowerCase().slice(0, 80);
      out.push({
        speaker: "narrator",
        text: `[music: ${cue}]`,
        spoken: false,
        musicCue: cue,
        pauseAfterMs: Math.min(30_000, Math.max(0, line.pauseAfterMs ?? 2500)),
        ...(line.paragraph !== undefined ? { paragraph: line.paragraph } : {}),
      });
      continue;
    }

    if (line.spoken === false) {
      out.push({
        speaker: "narrator",
        text: rawText,
        spoken: false,
        ...(line.pauseAfterMs !== undefined
          ? { pauseAfterMs: Math.min(30_000, Math.max(0, line.pauseAfterMs)) }
          : {}),
        ...(line.paragraph !== undefined ? { paragraph: line.paragraph } : {}),
      });
      continue;
    }

    const rawSpeaker = line.speaker.trim();
    const matched = speakerMap.get(rawSpeaker.toLowerCase()) ?? speakerMap.get(characterSlug(rawSpeaker));
    const existingDir = line.direction?.trim();

    if (matched) {
      out.push({
        speaker: matched.slice(0, 120),
        text: rawText,
        ...(existingDir ? { direction: existingDir.slice(0, 500) } : {}),
        ...(line.pauseAfterMs !== undefined
          ? { pauseAfterMs: Math.min(30_000, Math.max(0, line.pauseAfterMs)) }
          : {}),
        ...(line.paragraph !== undefined ? { paragraph: line.paragraph } : {}),
      });
    } else {
      const npcDir = existingDir ? `as ${rawSpeaker}, ${existingDir}` : `as ${rawSpeaker}`;
      out.push({
        speaker: "narrator",
        text: rawText,
        direction: npcDir.slice(0, 500),
        ...(line.pauseAfterMs !== undefined
          ? { pauseAfterMs: Math.min(30_000, Math.max(0, line.pauseAfterMs)) }
          : {}),
        ...(line.paragraph !== undefined ? { paragraph: line.paragraph } : {}),
      });
    }
  }

  return out;
}

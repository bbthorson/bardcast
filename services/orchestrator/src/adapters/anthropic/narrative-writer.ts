import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import {
  attributeQuestion,
  CharacterCard,
  playSeat,
  type AbilityScore,
  type ActionEffect,
} from "@bardcast/domain";
import {
  draftScene,
  MemoryFS,
  MockDecisionScorer,
  renderScriptTranscript,
  runScene,
  type WriterClient,
} from "@bbthorson/pinakes";
import { z } from "zod";
import type { DecisionModel } from "../../ports/decision-model.js";
import type {
  ChapterPlan,
  CreationConversation,
  NarrativeCharacter,
  NarrativeWriter,
  PlanChapterInput,
  ProposedCheck,
  ReviseCardLineInput,
  RoundPromptInput,
  StoryPromptIdea,
  SuggestPromptsWriterInput,
  WriteCardInput,
  WriteChapterInput,
  WriteQuestionInput,
  WrittenChapter,
} from "../../ports/narrative-writer.js";
import { aiGatewayBaseUrl, aiGatewayHeaders, type AiGatewayConfig } from "../ai-gateway.js";
import {
  buildCampaignSceneSpec,
  buildCampaignUniverse,
  createPinakesDecisionScorer,
  normalizeScriptLines,
} from "./pinakes-bridge.js";
import { NARRATOR_STYLE } from "./narrator-style.js";

export const DEFAULT_NARRATIVE_MODEL = "claude-opus-5-5";

/** Server-side fallback on a refusal: the API retries on the model Anthropic recommends for that category. */
const FALLBACK_BETA = "server-side-fallback-2026-07-01";

const AbilityScoreEnum = z.enum([
  "strength",
  "dexterity",
  "constitution",
  "intelligence",
  "wisdom",
  "charisma",
]);

export interface ClaudeNarrativeWriterConfig {
  apiKey: string;
  /** Defaults to Claude Opus 5.5. */
  model?: string;
  /** Send requests through a Cloudflare AI Gateway's `anthropic` route. Same key; the gateway passes them through. */
  gateway?: AiGatewayConfig;
  /** Decision model (Workers AI Clef in prod, Stub offline) for Pinakes Scene Mode scoring. */
  decisions?: DecisionModel;
  /** Tests hand in a fake; the Worker and Node both have a global fetch. */
  fetch?: typeof fetch;
}

/** Claude declined to write this, even after the server-side fallback. */
export class NarrativeRefusedError extends Error {
  constructor(readonly category: string | null) {
    super(`the narrative model declined${category ? ` (${category})` : ""}`);
    this.name = "NarrativeRefusedError";
  }
}

const QuestionOutput = z.object({ question: z.string() });
const CardOutput = z.object({
  concept: z.string(),
  quirks: z.array(z.string()),
  drives: z.array(z.string()),
  quote: z.string(),
});
const LineOutput = z.object({ line: z.string() });

const SimpleEffectOutput = z.object({
  hitPoints: z.number().int().min(-20).max(20).optional(),
  conditionsAdded: z.array(z.string()).default([]),
  conditionsRemoved: z.array(z.string()).default([]),
});

const ChapterPlanOutput = z.object({
  title: z.string(),
  storyDate: z.string().optional(),
  povCharacterId: z.string(),
  sceneSetup: z.string(),
  directorIntent: z.string(),
  lockedMoves: z.array(
    z.object({
      characterId: z.string(),
      tactic: z.string(),
      notice: z.string(),
      say: z.string(),
      holdBack: z.string(),
      physicalTell: z.string(),
    }),
  ),
  npcs: z
    .array(
      z.object({
        name: z.string(),
        role: z.string(),
        knows: z.string().optional(),
      }),
    )
    .default([]),
  checks: z
    .array(
      z.object({
        characterId: z.string(),
        label: z.string(),
        ability: AbilityScoreEnum,
        dc: z.number().int().min(5).max(30),
        decisionNode: z.boolean().default(false),
        onSuccess: SimpleEffectOutput.optional(),
        onFailure: SimpleEffectOutput.optional(),
      }),
    )
    .default([]),
  beats: z.array(
    z.object({
      characterId: z.string(),
      state: z.string(),
      storyDate: z.string(),
    }),
  ),
});

/** What a prompt can draw out of someone we don't know well yet. */
const LEARN = {
  sheet: "we'd like to learn what they're like",
  behavior: "we'd like to see them make a hard choice",
  voice: "we'd like to hear more of their voice, loud and soft",
} as const;

const SuggestedPromptsOutput = z.object({
  suggestions: z.array(
    z.object({
      title: z.string(),
      scene: z.string(),
      characterId: z.string(),
      intent: z.enum(["story", "behavior", "sheet", "voice"]),
      rationale: z.string(),
      spot: z.string(),
    }),
  ),
});

/**
 * NarrativeWriter on Claude + Pinakes 2.6.0 Scene Mode:
 * - Session zero: follow-up questions, reveal card, and line revisions.
 * - Chapters: two-stage `planChapter` (locked player moves + SRD check proposals)
 *   followed by `writeChapter` (in-memory Pinakes universe → blind NPC reaction wave →
 *   speaker-tagged podcast script).
 * - Story momentum: `suggestPrompts` grounded in recent chapters and campaign premise.
 */
export class ClaudeNarrativeWriter implements NarrativeWriter {
  private readonly client: Anthropic;
  private readonly decisions: DecisionModel | undefined;
  readonly model: string;

  constructor(config: ClaudeNarrativeWriterConfig) {
    this.model = config.model ?? DEFAULT_NARRATIVE_MODEL;
    this.decisions = config.decisions;
    this.client = new Anthropic({
      apiKey: config.apiKey,
      ...(config.gateway ? { baseURL: aiGatewayBaseUrl(config.gateway, "anthropic") } : {}),
      defaultHeaders: aiGatewayHeaders(config.gateway),
      ...(config.fetch ? { fetch: config.fetch } : {}),
    });
  }

  async writeQuestion(input: WriteQuestionInput): Promise<string> {
    const [a, b] = input.candidates;
    const { question } = await this.ask(QuestionOutput, "medium", [
      conversationBlock(input.conversation, input.name),
      `Ask the player your next question, out loud.

What you're trying to learn: ${attributeQuestion(input.attribute)}
It's between these two, and you can't tell which yet:
- ${a.meaning}
- ${b.meaning}

Write one question whose answer would tell those two apart. Build it on something the player actually said, and put them in a moment of the story where they have to do something. One or two sentences, under 35 words, with one question mark, at the end.

It should feel like the next turn of the story, never a quiz or a session on the couch:
- Ask what they do, say or notice, or what happened. Don't ask why they are the way they are, how something makes them feel, or what kind of person they are.
- Don't tell them what their answer meant, or guess at a fear, a wound or a motive they haven't mentioned.
- Don't name or hint at either option, and don't offer a choice of two things to do.
- Leave it open. Nothing in the question should sound like the right answer, or like the one you're hoping for.

Before you settle on it, imagine how each of the two would answer. If they'd say the same thing, choose a different moment.`,
    ]);
    return question.trim();
  }

  async writeCard(input: WriteCardInput): Promise<CharacterCard> {
    const card = await this.ask(CardOutput, "medium", [
      conversationBlock(input.conversation, input.name),
      `${settledBlock(input.name, input.settled)}

Write the front of ${input.name}'s character card, the first thing the player sees of who they made:
- concept: one line, under 25 words, that makes someone want to play alongside them.
- quirks: exactly three, each one short sentence, specific and a little funny or a little sad.
- drives: one to three, each a short sentence about what they want.
- quote: copied word for word from one of the player's answers above, the line that sounds most like them. Don't change a word.

Draw everything from what the player said. Don't invent a backstory they didn't give.`,
    ]);
    return fitCard(card);
  }

  async reviseCardLine(input: ReviseCardLineInput): Promise<string> {
    const { line } = input;
    const current =
      line.field === "quirk" ? input.card.quirks[line.index] : line.field === "drive" ? input.card.drives[line.index] : input.card[line.field];
    const rule =
      line.field === "quote"
        ? "A different line copied word for word from one of the player's answers above. Don't change a word."
        : line.field === "concept"
          ? "One line, under 25 words."
          : "One short sentence.";
    const { line: text } = await this.ask(LineOutput, "medium", [
      conversationBlock(input.conversation, input.name),
      `${settledBlock(input.name, input.settled)}

The card so far:
${JSON.stringify(input.card, null, 2)}

The player said "not quite" about this ${line.field}: "${current ?? ""}"
Write a different take on it: not a paraphrase, a new idea, still drawn from what they said. ${rule}`,
    ]);
    return text.trim();
  }

  async planChapter(input: PlanChapterInput): Promise<ChapterPlan> {
    const index = input.priorChapters.length + 1;
    const lead = chapterLead(input.characters, input.roundPrompts, input.priorChapters.length);
    const raw = await this.ask(ChapterPlanOutput, "medium", [
      campaignContextBlock(input.campaign, input.characters, input.priorChapters, input.roundPrompts, input.directorNote),
      `Plan Chapter ${index} of this actual-play podcast campaign.

Your job is to structure the chapter BEFORE dice are rolled and BEFORE the script is drafted:
- title: a sharp, concrete chapter title (no "Chapter N:" prefix).
- storyDate: an in-world plain-string date${input.campaign.calendar ? ` fitting the "${input.campaign.calendar}" calendar` : ""} (e.g. "the 3rd of Firstmoon").
- povCharacterId: whose thoughts the narrator may tell this chapter. Use ${lead}: it goes round the party. Only if the DM steering note asks for somebody else, use theirs (${input.characters.map((c) => c.id).join(", ")}). It isn't whose story it is: everyone in the party speaks, and does something that changes what happens.
- sceneSetup: concrete place, weather/light, immediate tension, and what sits in front of the party.
- directorIntent: narrator-only direction for how the scene expands past the player replies into a compelling 5–10 minute arc (include a travel or passage-of-time beat if natural).
- lockedMoves: EXACTLY one entry per party character id, anchored directly on that player's replies above (and honoring their drives/exemplars). Each entry gives tactic, notice, say (in their voice), holdBack, and physicalTell. This is audio, so physicalTell is something a listener can hear them do: a boot stopping on gravel, a buckle, a breath before they answer, a silence that goes on too long. Never a look, an expression or a silent gesture, and different for each of them.
- npcs: at most 1 supporting NPC who should react blindly to what the party says/does (empty array if no NPC is needed). Do not reuse a player character's name.
- checks: 1–3 meaningful D&D SRD 5.2 ability checks triggered by what characters attempt (DC 10 easy, 15 medium, 20 hard). Failure must be a dramatic setback (small HP loss or condition like "bruised", "winded", "cornered"), never instant death.
- beats: one state-event beat per party character summarizing how this chapter changes them.

Return valid JSON matching the schema.`,
    ]);
    return fitChapterPlan(raw, input.characters, input.roundPrompts, index, lead);
  }

  async writeChapter(input: WriteChapterInput): Promise<WrittenChapter> {
    const plan =
      input.plan ??
      (await this.planChapter({
        campaign: input.campaign,
        characters: input.characters,
        priorChapters: input.priorChapters,
        ...(input.roundPrompts ? { roundPrompts: input.roundPrompts } : {}),
        ...(input.directorNote !== undefined ? { directorNote: input.directorNote } : {}),
      }));

    const build = buildCampaignUniverse({
      campaign: input.campaign,
      characters: input.characters,
      npcs: plan.npcs ?? [],
      priorChapters: input.priorChapters,
      model: this.model,
    });

    const scene = buildCampaignSceneSpec({
      build,
      characters: input.characters,
      plan,
      model: this.model,
      ...(input.roundPrompts ? { roundPrompts: input.roundPrompts } : {}),
      ...(input.directorNote !== undefined ? { directorNote: input.directorNote } : {}),
      ...(input.resolvedChecks ? { resolvedChecks: input.resolvedChecks } : {}),
    });

    const sceneFs = new MemoryFS({}, "/scene");
    const scorer = this.decisions ? createPinakesDecisionScorer(this.decisions) : new MockDecisionScorer();
    const writerClient = this.client as unknown as WriterClient;

    const sceneRes = await runScene({
      universe: build.universe,
      scene,
      sceneFs,
      stages: ["brief", "moves", "sample", "compose"],
      writerClient,
      scorer,
    });
    if (!sceneRes.ok || !sceneRes.handoff) {
      throw new Error(`Pinakes scene compose failed: ${sceneRes.errors.join("; ") || "missing handoff"}`);
    }

    const speakers = build.pcEntries.map((p) => ({ id: p.id, name: p.displayName }));
    const draftRes = await draftScene(build.universe, {
      handoff: sceneRes.handoff,
      story: "01_campaign",
      format: "script",
      speakers,
      strictSpeakers: false,
      model: this.model,
      effort: "medium",
      priorChapters: build.priorChaptersCount,
      client: writerClient,
    });

    if (!draftRes.ok || !draftRes.script?.length) {
      const msg = draftRes.errors.join("; ") || "empty script";
      if (/refus/i.test(msg)) {
        throw new NarrativeRefusedError(null);
      }
      // Never the secret itself: whoever runs Bardcast sees this, and may be playing.
      throw new Error(`Pinakes script draft failed: ${msg.replace(/(held-secret rule\(s\)).*/s, "$1")}`);
    }

    const script = normalizeScriptLines(draftRes.script, input.characters);
    const transcript = renderScriptTranscript(script, speakers);
    const title = (draftRes.title?.trim() || plan.title).slice(0, 300);

    return {
      title,
      transcript,
      script,
      ...(plan.storyDate ? { storyDate: plan.storyDate } : {}),
      beats: plan.beats,
      ...(plan.checks ? { checks: plan.checks } : {}),
      ...(plan.actions ? { actions: plan.actions } : {}),
    };
  }

  async suggestPrompts(input: SuggestPromptsWriterInput): Promise<StoryPromptIdea[]> {
    const count = Math.max(1, Math.min(8, input.count ?? 3));
    const allowedIds = new Set(input.characters.map((c) => c.id));
    const partySummary = input.characters
      .map((c) => `- ${c.id} (${c.profile.displayName}): ${c.profile.concept ?? "adventurer"}${c.profile.drives?.length ? ` | drives: ${c.profile.drives.join(", ")}` : ""}`)
      .join("\n");
    const latest = input.priorChapters.at(-1);
    const priorBlock = latest
      ? `Latest chapter (#${latest.index} — ${latest.title}${latest.storyDate ? `, ${latest.storyDate}` : ""}):\n${(latest.transcript ?? "").slice(0, 2500)}`
      : "No chapters have been told yet. Suggest opening hooks that establish chemistry and tension.";
    const recentBlock =
      input.recentPrompts.length > 0
        ? `Recent questions already asked (do not repeat these):\n${input.recentPrompts.map((p) => `- [${p.intent}] ${p.title}`).join("\n")}`
        : "No prompts have been sent yet.";

    const { place } = input;
    const spots = new Set(place?.spots.map((s) => s.id));
    const placeBlock = place
      ? `The party is at ${place.name}. ${place.about}\n${place.aim ? `What the DM wants from it: ${place.aim}\n` : ""}Spots, as id: what's there\n${place.spots.map((s) => `- ${s.id}: ${s.about}`).join("\n")}`
      : null;
    const spotlight = (input.spotlight ?? []).filter((s) => allowedIds.has(s.characterId));

    const { suggestions } = await this.ask(SuggestedPromptsOutput, "low", [
      `Campaign: ${input.campaign.title}\nPremise: ${input.campaign.premise ?? "An unfolding tabletop adventure."}`,
      `Party:\n${partySummary || "- (no seated characters)"}`,
      priorBlock,
      recentBlock,
      ...(placeBlock ? [placeBlock] : []),
      `Suggest ${count} short, concrete voice prompts the DM can send the players right now to move the story forward.
- Mix whole-party prompts (characterId: "") and spotlight prompts aimed at a specific character id from the party list.
- Each title is one spoken question under 25 words.
- Each scene sets one vivid moment in 1–2 short sentences.
- Each rationale briefly explains why this question pulls the arc forward now.
- Stay in the fiction. Never mention mechanics, dice, or AI.
${
  place
    ? `- Every prompt happens at one of the spots above: put its id in "spot", and use a different spot each time while you can. The scene is what the player finds there; the title is what they're asked.
- Players do these in any order, on their own time. None may depend on another having happened.`
    : `- Leave "spot" empty.`
}${spotlight.length > 0 ? `\n- Aim at least one prompt at each of: ${spotlight.map((s) => `${s.characterId}${s.learn ? ` (${LEARN[s.learn]})` : ""}`).join("; ")}.` : ""}`,
    ]);

    return suggestions
      .map((s) => ({
        title: s.title.trim().slice(0, 300),
        scene: s.scene.trim().slice(0, 1000),
        characterId: allowedIds.has(s.characterId.trim()) ? s.characterId.trim() : "",
        intent: s.intent,
        rationale: s.rationale.trim().slice(0, 400),
        ...(spots.has(s.spot.trim()) ? { spot: s.spot.trim() } : {}),
      }))
      .filter((s) => s.title.length > 0)
      .slice(0, count);
  }

  /** One short structured call with the narrator's style as the system prompt. */
  private async ask<T extends z.ZodType>(schema: T, effort: "low" | "medium" | "high", content: string[]): Promise<z.infer<T>> {
    const message = await this.client.beta.messages.parse({
      model: this.model,
      max_tokens: 16000,
      betas: [FALLBACK_BETA],
      fallbacks: "default",
      output_config: { effort, format: betaZodOutputFormat(schema) },
      system: [{ type: "text", text: NARRATOR_STYLE, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: content.map((text) => ({ type: "text" as const, text })) }],
    });
    return this.parsed(message, schema);
  }

  private parsed<T extends z.ZodType>(
    message: { stop_reason: string | null; stop_details?: { type: string; category?: string | null } | null; parsed_output?: unknown },
    schema: T,
  ): z.infer<T> {
    if (message.stop_reason === "refusal") throw new NarrativeRefusedError(message.stop_details?.category ?? null);
    if (message.stop_reason === "max_tokens") throw new Error(`${this.model} ran out of room before finishing`);
    const result = schema.safeParse(message.parsed_output);
    if (!result.success) throw new Error(`${this.model} returned output that doesn't fit: ${result.error.message}`);
    return result.data;
  }
}

function campaignContextBlock(
  campaign: PlanChapterInput["campaign"],
  characters: NarrativeCharacter[],
  priorChapters: string[],
  roundPrompts?: RoundPromptInput[],
  directorNote?: string,
): string {
  const parts: string[] = [
    `Campaign: ${campaign.title}${campaign.calendar ? ` (calendar: ${campaign.calendar})` : ""}`,
    `Premise: ${campaign.premise?.trim() || "An ongoing tabletop adventure."}`,
  ];

  const charLines = characters.map((c) => {
    const played = c.seat ? playSeat(c.seat) : null;
    const stats = played
      ? `class ${played.class} lvl ${played.level}, HP ${c.seat?.state?.hitPoints ?? played.maxHitPoints}/${played.maxHitPoints}`
      : "no sheet stats yet";
    const traits = (c.seat?.traits ?? [])
      .filter((t) => (t.confidence ?? 0) >= 60)
      .map((t) => (t.value ? `${t.name}=${t.value}` : t.name))
      .join(", ");
    const exemplars = (c.behavior?.exemplars ?? []).slice(-4).map((e) => `"${e}"`).join(" | ");
    const keepsakes = c.keepsakes?.length ? `keepsakes: ${c.keepsakes.map((k) => k.title).join(", ")}` : "";
    return [
      `- ${c.id} (${c.profile.displayName}): ${c.profile.concept ?? "adventurer"} [${stats}]`,
      c.profile.drives?.length ? `  drives: ${c.profile.drives.join("; ")}` : "",
      traits ? `  traits: ${traits}` : "",
      exemplars ? `  voice samples: ${exemplars}` : "",
      keepsakes ? `  ${keepsakes}` : "",
    ]
      .filter(Boolean)
      .join("\n");
  });
  parts.push(`Party:\n${charLines.join("\n")}`);

  const recentPrior = priorChapters.filter((p) => p.trim()).slice(-2);
  if (recentPrior.length > 0) {
    parts.push(
      `Prior chapter transcripts (most recent last):\n${recentPrior.map((p, i) => `--- Prior ${i + 1} ---\n${p.slice(0, 3000)}`).join("\n\n")}`,
    );
  }

  if (roundPrompts && roundPrompts.length > 0) {
    const promptLines = roundPrompts.map((p) => {
      const replyLines =
        p.replies.length > 0
          ? p.replies
              .map((r) => `  ${r.characterName} (${r.characterId}): <player>${r.transcript}</player>`)
              .join("\n")
          : "  (no transcripts recorded yet)";
      if (p.path) {
        const { askedOf, dmSaid } = p.path;
        return `The characters talking to each other on the road${askedOf ? `, starting with something said to ${askedOf}` : ""}:${dmSaid ? `\n  The DM: <player>${dmSaid}</player>` : ""}\n${replyLines}`;
      }
      return `DM Prompt [${p.intent}]: ${p.title}${p.scene ? ` (${p.scene})` : ""}\n${replyLines}`;
    });
    parts.push(`This round's prompts & player replies (fixed canon anchors):\n${promptLines.join("\n\n")}`);
  }

  if (directorNote?.trim()) {
    parts.push(`DM steering note: ${directorNote.trim()}`);
  }

  return parts.join("\n\n");
}

/**
 * Whose thoughts a chapter may tell. It goes round the party in order, skipping
 * anyone who didn't answer this round, so nobody's the main character for good
 * and nobody has thoughts written for them that they gave us nothing for.
 */
export function chapterLead(characters: Pick<NarrativeCharacter, "id">[], roundPrompts: RoundPromptInput[] | undefined, priorChapters: number): string {
  if (characters.length === 0) return "narrator";
  const from = priorChapters % characters.length;
  const inTurn = [...characters.slice(from), ...characters.slice(0, from)];
  const answered = new Set(roundPrompts?.flatMap((p) => p.replies).filter((r) => r.transcript.trim()).map((r) => r.characterId));
  return (inTurn.find((c) => answered.has(c.id)) ?? inTurn[0]!).id;
}

function toActionEffect(characterId: string, raw?: z.infer<typeof SimpleEffectOutput>): ActionEffect[] {
  if (!raw) return [];
  if (raw.hitPoints === undefined && raw.conditionsAdded.length === 0 && raw.conditionsRemoved.length === 0) {
    return [];
  }
  return [
    {
      target: `at://${characterId}`,
      ...(raw.hitPoints !== undefined ? { hitPoints: raw.hitPoints } : {}),
      conditionsAdded: raw.conditionsAdded.slice(0, 4).map((c) => c.slice(0, 80)),
      conditionsRemoved: raw.conditionsRemoved.slice(0, 4).map((c) => c.slice(0, 80)),
      itemsGained: [],
      itemsLost: [],
      itemsChanged: [],
    },
  ];
}

function fitChapterPlan(
  raw: z.infer<typeof ChapterPlanOutput>,
  characters: NarrativeCharacter[],
  roundPrompts: RoundPromptInput[] | undefined,
  chapterIndex: number,
  lead: string,
): ChapterPlan {
  const validIds = new Set(characters.map((c) => c.id));
  const povCharacterId = validIds.has(raw.povCharacterId) ? raw.povCharacterId : lead;
  const storyDate = raw.storyDate?.trim().slice(0, 80) || `Day ${chapterIndex}`;

  const rawMoveById = new Map(raw.lockedMoves.map((m) => [m.characterId, m]));
  const lockedMoves = characters.map((c) => {
    const found = rawMoveById.get(c.id);
    if (found) {
      return {
        characterId: c.id,
        tactic: found.tactic.trim() || "Respond to the scene.",
        notice: found.notice.trim(),
        say: found.say.trim() || "Let us keep moving.",
        holdBack: found.holdBack.trim(),
        physicalTell: found.physicalTell.trim(),
      };
    }
    const reply = roundPrompts?.flatMap((p) => p.replies).find((r) => r.characterId === c.id && r.transcript.trim());
    return {
      characterId: c.id,
      tactic: "Hold steady and act on instinct.",
      notice: "The shift in the room.",
      say: reply?.transcript.trim().slice(0, 600) || "I am watching closely.",
      holdBack: "Private doubt.",
      physicalTell: "A breath before the first step.",
    };
  });

  const checks: ProposedCheck[] = raw.checks
    .filter((chk) => validIds.has(chk.characterId))
    .slice(0, 3)
    .map((chk) => ({
      characterId: chk.characterId,
      label: chk.label.trim().slice(0, 200) || "press forward",
      ability: chk.ability as AbilityScore,
      dc: Math.min(30, Math.max(5, chk.dc)),
      decisionNode: chk.decisionNode,
      onSuccess: toActionEffect(chk.characterId, chk.onSuccess),
      onFailure: toActionEffect(chk.characterId, chk.onFailure),
    }));

  const beats = raw.beats
    .filter((b) => validIds.has(b.characterId))
    .map((b) => ({
      characterId: b.characterId,
      state: b.state.trim().slice(0, 400),
      storyDate: b.storyDate.trim().slice(0, 80) || storyDate,
    }))
    .filter((b) => b.state.length > 0);

  const npcs = raw.npcs
    .filter((n) => n.name.trim().length > 0)
    .slice(0, 1)
    .map((n) => ({
      name: n.name.trim().slice(0, 80),
      role: n.role.trim().slice(0, 200),
      ...(n.knows?.trim() ? { knows: n.knows.trim().slice(0, 400) } : {}),
    }));

  return {
    title: raw.title.trim().slice(0, 300) || `Chapter ${chapterIndex}`,
    storyDate,
    povCharacterId,
    sceneSetup: raw.sceneSetup.trim() || "The party faces the next turn in the road.",
    directorIntent: raw.directorIntent.trim() || "Expand the party's replies into a vivid, grounded scene.",
    lockedMoves,
    npcs,
    checks,
    beats:
      beats.length > 0
        ? beats
        : characters.map((c) => ({
            characterId: c.id,
            state: `${c.profile.displayName} takes the next step in the story.`,
            storyDate,
          })),
  };
}

function conversationBlock(conversation: CreationConversation, name?: string): string {
  const turns = conversation
    .map((t) => `Narrator: ${t.narrator}${t.player !== undefined ? `\n<player>${t.player}</player>` : ""}`)
    .join("\n\n");
  return `Session zero: a player is making a new character by answering you out loud.${name ? ` The character's name is ${name}.` : ""}

The conversation so far:
${turns}`;
}

function settledBlock(name: string, settled: Record<string, string>): string {
  const lines = Object.entries(settled).map(([k, v]) => `- ${k}: ${v}`);
  return `What's settled about ${name} (for you to know, not to name on the card):\n${lines.join("\n")}`;
}

/** Fit a written card to the domain's limits rather than reject a good card over a long line. */
function fitCard(card: z.infer<typeof CardOutput>): CharacterCard {
  const clip = (s: string, n: number) => s.trim().slice(0, n);
  const nonEmpty = (xs: string[], n: number) => xs.map((x) => clip(x, n)).filter(Boolean);
  return CharacterCard.parse({
    concept: clip(card.concept, 300),
    quirks: nonEmpty(card.quirks, 200).slice(0, 3),
    drives: nonEmpty(card.drives, 200).slice(0, 3),
    quote: clip(card.quote, 300),
  });
}

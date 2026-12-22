import { openBehavior } from "@bardcast/domain";
import type { CoreServices, NarrativeCharacter, StoryPromptIdea, SuggestPromptsWriterInput } from "../ports/index.js";
import { checkReadiness } from "./check-readiness.js";

export interface PromptSuggestion {
  title: string;
  scene: string;
  /** Which character the prompt is aimed at (empty string for whole party). */
  characterId: string;
  /** Which readiness axis it's meant to advance. */
  intent: "sheet" | "behavior" | "voice" | "story";
  /** Why the system is suggesting this now. */
  rationale: string;
}

/**
 * Step 5 of the loop: hand the DM new prompt ideas. Two sources feed this:
 *  1. Readiness gaps — for any not-yet-ready character, suggest a prompt aimed
 *     at their weakest axis (`nextFocus`).
 *  2. Story momentum — given the latest chapter and premise, consult
 *     `NarrativeWriter.suggestPrompts` when `includeStory` is enabled.
 */
export async function suggestPrompts(
  svc: CoreServices,
  input: { campaignId: string; characterIds: string[]; includeStory?: boolean },
): Promise<PromptSuggestion[]> {
  const readiness = await checkReadiness(svc, {
    campaignId: input.campaignId,
    characterIds: input.characterIds,
  });
  const suggestions: PromptSuggestion[] = [];

  for (const { characterId, nextFocus } of readiness.blocking) {
    if (!nextFocus) continue;
    suggestions.push(gapPrompt(characterId, nextFocus));
  }

  if (input.includeStory !== false) {
    for (const idea of await storyIdeas(svc, { ...input, count: 3 })) {
      suggestions.push({
        title: idea.title,
        scene: idea.scene,
        characterId: idea.characterId,
        intent: idea.intent,
        rationale: idea.rationale,
      });
    }
  }

  return suggestions;
}

/**
 * Ideas from the writer, grounded in the party, the last few chapters and what's
 * been asked lately. Best effort: none if it can't be reached.
 */
export async function storyIdeas(
  svc: CoreServices,
  input: {
    campaignId: string;
    characterIds: string[];
    count: number;
    /** Questions already on the table, asked or not, so they aren't suggested again. */
    avoid?: SuggestPromptsWriterInput["recentPrompts"];
  } & Pick<SuggestPromptsWriterInput, "place" | "spotlight">,
): Promise<StoryPromptIdea[]> {
  if (!svc.narrative.suggestPrompts) return [];
  try {
    const campaign = await svc.store.getCampaign(input.campaignId);
    if (!campaign) return [];
    const [chapters, prompts] = await Promise.all([
      svc.store.listChapters(input.campaignId),
      svc.store.listPrompts(input.campaignId),
    ]);
    const characters: NarrativeCharacter[] = [];
    for (const id of input.characterIds) {
      const profile = await svc.store.getCharacter(id);
      if (!profile) continue;
      const [seat, behavior] = await Promise.all([
        svc.store.getSeat(input.campaignId, id),
        svc.store.getBehavior(id),
      ]);
      characters.push({
        id,
        profile,
        seat,
        behavior: behavior && openBehavior(behavior),
      });
    }
    const allowedIds = new Set(characters.map((c) => c.id));
    const ideas = await svc.narrative.suggestPrompts({
      campaign,
      characters,
      priorChapters: chapters
        .filter((ch) => ch.status === "ready" || ch.status === "script_ready")
        .slice(-3)
        .map((ch) => ({
          index: ch.index,
          title: ch.title,
          ...(ch.transcript !== undefined ? { transcript: ch.transcript } : {}),
          ...(ch.storyDate !== undefined ? { storyDate: ch.storyDate } : {}),
        })),
      recentPrompts: [
        ...prompts
          .filter((p) => !p.whisperTo && p.heardBy === "party")
          .slice(-8)
          .map((p) => ({
            title: p.title,
            ...(p.scene ? { scene: p.scene } : {}),
            intent: p.intent ?? "story",
          })),
        ...(input.avoid ?? []),
      ],
      count: input.count,
      ...(input.place ? { place: input.place } : {}),
      ...(input.spotlight?.length ? { spotlight: input.spotlight } : {}),
    });
    return ideas.map((idea) => ({ ...idea, characterId: allowedIds.has(idea.characterId) ? idea.characterId : "" }));
  } catch (err) {
    console.warn(`[suggest-prompts] story suggestions failed for ${input.campaignId}:`, err);
    return [];
  }
}

function gapPrompt(
  characterId: string,
  axis: "sheet" | "behavior" | "voice",
): PromptSuggestion {
  switch (axis) {
    case "sheet":
      return {
        characterId,
        intent: "sheet",
        title: "Tell me about a scar you carry — where did it come from?",
        scene:
          "The party makes camp. Firelight catches an old mark on your skin and someone asks about it.",
        rationale: "Character sheet is thin — this draws out background and a defining trait.",
      };
    case "behavior":
      return {
        characterId,
        intent: "behavior",
        title: "A stranger offers you a shortcut that means abandoning a wounded ally. What do you do?",
        scene: "The road forks. One path is fast and cold; the other, slow and loyal.",
        rationale: "Need more decision examples to model how this character acts under pressure.",
      };
    case "voice":
      return {
        characterId,
        intent: "voice",
        title: "Say your character's battle cry — and then a line they'd whisper to a friend.",
        scene: "Two registers, loud and soft, so we capture your full range.",
        rationale: "Voice clone needs more (and more varied) audio before it's ready.",
      };
  }
}

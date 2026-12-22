import { DC, playerQuoteFrom, type CharacterCard } from "@bardcast/domain";
import type {
  NarrativeWriter,
  ReviseCardLineInput,
  StoryPromptIdea,
  SuggestPromptsWriterInput,
  WriteCardInput,
  WriteChapterInput,
  WriteQuestionInput,
  WrittenChapter,
} from "../ports/narrative-writer.js";

/**
 * Stub NarrativeWriter — returns a deterministic placeholder chapter so the loop
 * runs end to end without an LLM. Real generation runs through
 * `ClaudeNarrativeWriter` + Pinakes 2.6.0 Scene Mode when `ANTHROPIC_API_KEY` is set.
 */
export class StubNarrativeWriter implements NarrativeWriter {
  async writeChapter(input: WriteChapterInput): Promise<WrittenChapter> {
    const names = input.characters.map((c) => c.profile.displayName);
    const index = input.priorChapters.length + 1;
    const replyLines = (input.roundPrompts ?? []).flatMap((p) =>
      p.replies.map((r) => ({
        speaker: r.characterId,
        text: r.transcript,
      })),
    );
    const replySummary =
      replyLines.length > 0
        ? `Round replies:\n${replyLines.map((l) => `- ${l.speaker}: ${l.text}`).join("\n")}\n`
        : "";
    return {
      title: `Chapter ${index}: The Road Goes On`,
      transcript:
        `[STUB NARRATIVE]\nCampaign: ${input.campaign.title}\n` +
        `Party: ${names.join(", ")}\n` +
        (input.directorNote ? `DM note: ${input.directorNote}\n` : "") +
        replySummary +
        `\nTODO(bardcast): real narrative generation from lore + character state.`,
      script: [
        {
          speaker: "narrator",
          text: `The road stretches out under a pale sky. ${input.campaign.title} begins its next telling.`,
        },
        ...(replyLines.length > 0
          ? replyLines
          : input.characters.map((c) => ({
              speaker: c.id,
              text: `“I am ready,” ${c.profile.displayName} murmurs, checking their gear.`,
            }))),
        { speaker: "narrator", text: "And so the company journeys forth into the unknown." },
      ],
      storyDate: "the 1st of Firstmoon",
      beats: input.characters.map((c) => ({
        characterId: c.id,
        state: `${c.profile.displayName} takes a first step into the unknown.`,
        storyDate: "the 1st of Firstmoon",
      })),
      checks: input.characters.map((c) => ({
        characterId: c.id,
        label: "read the road ahead",
        ability: "wisdom",
        dc: DC.easy,
      })),
    };
  }

  async suggestPrompts(input: SuggestPromptsWriterInput): Promise<StoryPromptIdea[]> {
    const latest = input.priorChapters.at(-1);
    return [
      {
        characterId: "",
        intent: "story",
        title: latest
          ? `After "${latest.title}", what do you carry forward — and what do you leave behind?`
          : `As ${input.campaign.title} begins, what pulls your character out onto the road today?`,
        scene: latest
          ? `The dust from ${latest.title} has barely settled.`
          : `Morning breaks across the edge of ${input.campaign.title}.`,
        rationale: latest
          ? `Continues story momentum from Chapter ${latest.index}.`
          : "Opens the campaign with a clear shared anchor.",
      },
    ];
  }

  /**
   * A template question naming both candidates. TODO(bardcast): an LLM that
   * phrases it in the narrator's voice and picks up the player's own details.
   */
  async writeQuestion(input: WriteQuestionInput): Promise<string> {
    const [a, b] = input.candidates;
    return `Tell me more. Is it closer to this: ${a.meaning}? Or this: ${b.meaning}?`;
  }

  /** A card from the settled attributes, quoting the player's longest answer. TODO(bardcast): an LLM. */
  async writeCard(input: WriteCardInput): Promise<CharacterCard> {
    const settled = Object.values(input.settled);
    return {
      concept: `${input.name}, ${settled.slice(0, 3).join(", ").toLowerCase() || "an adventurer"}.`,
      quirks: settled.slice(3, 6).map((s) => `Known for being ${s.toLowerCase()}.`).concat(settled.length > 3 ? [] : ["Keeps their own counsel."]),
      drives: ["To find out what they're made of."],
      quote: playerQuoteFrom(input.conversation.flatMap((t) => (t.player ? [t.player] : []))),
    };
  }

  async reviseCardLine(input: ReviseCardLineInput): Promise<string> {
    const line = input.line;
    switch (line.field) {
      case "concept":
        return `${input.name}, still finding their way.`;
      case "quote":
        return input.card.quote;
      case "quirk":
        return `Has a habit nobody's named yet (${line.index + 1}).`;
      case "drive":
        return "To prove someone wrong.";
    }
  }
}

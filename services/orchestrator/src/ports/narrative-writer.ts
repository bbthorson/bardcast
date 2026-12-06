import type {
  AbilityScore,
  ActionEffect,
  ActionKind,
  BehaviorModel,
  Campaign,
  CampaignAction,
  CampaignSeat,
  CharacterCard,
  CharacterProfile,
  CreationAttribute,
  RollMode,
  RpgActorEquipmentItem,
  ScriptLine,
} from "@bardcast/domain";

export interface NarrativeCharacter {
  id: string;
  profile: CharacterProfile;
  /** The character at this table: reply-inferred traits and the sheet as played here. */
  seat: CampaignSeat | null;
  behavior: BehaviorModel | null;
  /** Verified cross-game rpg.actor keepsakes the narrator may weave into story flavor. */
  keepsakes?: RpgActorEquipmentItem[];
}

export interface WriteChapterInput {
  campaign: Campaign;
  /** The ready party to feature. */
  characters: NarrativeCharacter[];
  /** Prior chapter transcripts for continuity (most recent last). */
  priorChapters: string[];
  /** Optional DM steer for this chapter. */
  directorNote?: string;
}

/**
 * A mechanical check proposed by the narrative writer for the Resolve stage
 * (docs/story-engine.md §2–3). `generateChapter` resolves each check
 * deterministically with `abilityCheck` against the chapter's master seed and
 * commits the resulting action once the chapter is ready.
 */
export interface ProposedCheck {
  /** Character id attempting the check (used to read their sheet modifier). */
  characterId: string;
  /** What is being attempted, e.g. "disarm the trap". */
  label: string;
  /** Which SRD 5.2 ability supplies the modifier. */
  ability: AbilityScore;
  /** Difficulty Class (e.g. DC.easy, DC.medium, DC.hard). */
  dc: number;
  mode?: RollMode;
  /** Action log kind; defaults to "check". */
  kind?: ActionKind;
  /** True when the character had a real alternative (backtrack target). */
  decisionNode?: boolean;
  /** Optional mechanical effects applied on success / critical-success. */
  onSuccess?: ActionEffect[];
  /** Optional mechanical effects applied on failure / critical-failure. */
  onFailure?: ActionEffect[];
}

export interface WrittenChapter {
  title: string;
  transcript: string;
  script?: ScriptLine[];
  /** In-world date (plain string — fantasy calendar). */
  storyDate?: string;
  /** Per-character beats to project into character.stateEvent records. */
  beats: Array<{ characterId: string; state: string; storyDate: string }>;
  /** Optional mechanical checks to resolve against the chapter's seed and commit to the action log. */
  checks?: ProposedCheck[];
  /** Optional non-roll mechanical actions (rest, item gained, healing, …) to commit once ready. */
  actions?: Array<Omit<CampaignAction, "campaign" | "chapter" | "createdAt">>;
}

/** Session zero so far: what the narrator asked and what the player said, in order. */
export type CreationConversation = Array<{ narrator: string; player?: string }>;

export interface WriteQuestionInput {
  conversation: CreationConversation;
  /** The character's name, once the player has said it. */
  name?: string;
  /** What the question is about. Chosen by Bardcast, not the writer. */
  attribute: CreationAttribute;
  /** The two options to tell apart, as key and meaning. */
  candidates: [{ key: string; meaning: string }, { key: string; meaning: string }];
}

export interface WriteCardInput {
  conversation: CreationConversation;
  name: string;
  /** What's settled, as attribute → option label ("class" → "Paladin"). */
  settled: Record<string, string>;
}

/** A line on the card's front. `quirk` and `drive` name one by index. */
export type CardLine =
  | { field: "concept" }
  | { field: "quote" }
  | { field: "quirk"; index: number }
  | { field: "drive"; index: number };

export interface ReviseCardLineInput extends WriteCardInput {
  card: CharacterCard;
  line: CardLine;
}

/**
 * Writes chapter prose from campaign lore + character state. The new creative
 * core. First adapter is an LLM call; the port keeps the loop provider-agnostic.
 *
 * It also speaks for the narrator in session zero
 * (docs/character-creation.md): it phrases follow-up questions and writes the
 * reveal card. It never decides what to ask about or settles an attribute.
 */
export interface NarrativeWriter {
  writeChapter(input: WriteChapterInput): Promise<WrittenChapter>;
  /** One narrator question that would tell the two candidates apart, in terms of what the player said. */
  writeQuestion(input: WriteQuestionInput): Promise<string>;
  /** The front of the reveal card. The quote must be the player's own words. */
  writeCard(input: WriteCardInput): Promise<CharacterCard>;
  /** A new take on one line of the card ("not quite"). Returns just that line. */
  reviseCardLine(input: ReviseCardLineInput): Promise<string>;
}

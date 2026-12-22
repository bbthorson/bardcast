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
  RollLogEntry,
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

export interface PromptReplyInput {
  characterId: string;
  characterName: string;
  transcript: string;
  replyUri?: string;
  createdAt?: string;
}

export interface RoundPromptInput {
  title: string;
  scene?: string;
  intent: "sheet" | "behavior" | "voice" | "story";
  antiphonyPromptUri?: string;
  replies: PromptReplyInput[];
}

export interface PlannedNpc {
  name: string;
  role: string;
  knows?: string;
}

export interface PlannedCharacterMove {
  characterId: string;
  tactic: string;
  notice: string;
  say: string;
  holdBack: string;
  physicalTell: string;
}

export interface ChapterPlan {
  title: string;
  storyDate?: string;
  povCharacterId: string;
  sceneSetup: string;
  directorIntent: string;
  lockedMoves: PlannedCharacterMove[];
  npcs?: PlannedNpc[];
  checks?: ProposedCheck[];
  actions?: Array<Omit<CampaignAction, "campaign" | "chapter" | "createdAt">>;
  beats: Array<{ characterId: string; state: string; storyDate: string }>;
}

export interface ResolvedChapterCheck {
  check: ProposedCheck;
  roll: RollLogEntry;
}

export interface PlanChapterInput {
  campaign: Campaign;
  characters: NarrativeCharacter[];
  priorChapters: string[];
  roundPrompts?: RoundPromptInput[];
  directorNote?: string;
}

export interface SuggestPromptsWriterInput {
  campaign: Campaign;
  characters: NarrativeCharacter[];
  priorChapters: Array<{ index: number; title: string; transcript?: string; storyDate?: string }>;
  recentPrompts: Array<{ title: string; scene?: string; intent: string }>;
  count?: number;
  /** Where the party is. When set, every idea happens at one of its spots. */
  place?: {
    name: string;
    about: string;
    /** What the DM wants from it. */
    aim?: string;
    spots: Array<{ id: string; about: string }>;
  };
  /** Characters who must each get an idea of their own, and what we'd still like to learn about them. */
  spotlight?: Array<{ characterId: string; learn?: "sheet" | "behavior" | "voice" }>;
}

export interface StoryPromptIdea {
  title: string;
  scene: string;
  characterId: string;
  intent: "story" | "behavior" | "sheet" | "voice";
  rationale: string;
  /** The spot it happens at, when a place was given. */
  spot?: string;
}

export interface WriteChapterInput {
  campaign: Campaign;
  /** The ready party to feature. */
  characters: NarrativeCharacter[];
  /** Prior chapter transcripts for continuity (most recent last). */
  priorChapters: string[];
  /** Optional party-open DM prompts and replies anchoring this round. */
  roundPrompts?: RoundPromptInput[];
  /** Optional DM steer for this chapter. */
  directorNote?: string;
  /** Optional master seed used when resolving mechanical checks. */
  seed?: number;
  /** Optional pre-computed chapter plan (from `planChapter`). */
  plan?: ChapterPlan;
  /** Optional deterministically resolved SRD checks so the script matches the dice. */
  resolvedChecks?: ResolvedChapterCheck[];
}

/**
 * A mechanical check proposed by the narrative writer for the Resolve stage
 * (docs/story-engine.md §2–3). `draftChapterScript` / `generateChapter`
 * resolves each check deterministically with `abilityCheck` against the
 * chapter's master seed and commits the resulting action once the chapter is ready.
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
 * Writes chapter prose/scripts from campaign lore + character state. The new creative
 * core. First adapter is an LLM call (backed by Pinakes 2.6 Scene Mode); the port keeps
 * the loop provider-agnostic.
 *
 * It also speaks for the narrator in session zero
 * (docs/character-creation.md): it phrases follow-up questions and writes the
 * reveal card. It never decides what to ask about or settles an attribute.
 */
export interface NarrativeWriter {
  /** Optional Plan stage: outline scene setup, locked player moves, NPCs, beats, and SRD checks before dice resolve. */
  planChapter?(input: PlanChapterInput): Promise<ChapterPlan>;
  writeChapter(input: WriteChapterInput): Promise<WrittenChapter>;
  /** Optional story-momentum prompt suggestions grounded in recent chapters and campaign premise. */
  suggestPrompts?(input: SuggestPromptsWriterInput): Promise<StoryPromptIdea[]>;
  /** One narrator question that would tell the two candidates apart, in terms of what the player said. */
  writeQuestion(input: WriteQuestionInput): Promise<string>;
  /** The front of the reveal card. The quote must be the player's own words. */
  writeCard(input: WriteCardInput): Promise<CharacterCard>;
  /** A new take on one line of the card ("not quite"). Returns just that line. */
  reviseCardLine(input: ReviseCardLineInput): Promise<string>;
}

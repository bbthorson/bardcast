import { z } from "zod";
import { CampaignAction } from "./action.js";
import { AtUri, Did, IsoDateTime, StoryDate } from "./ids.js";
import { GearPolicy } from "./items.js";
import { ReadinessPreset } from "./readiness.js";
import { Outcome, RollLogEntry } from "./resolution.js";

/** Zod mirror of app.bardcast.campaign.campaign. */
export const Campaign = z.object({
  title: z.string().min(1).max(200),
  dm: Did,
  premise: z.string().max(5000).optional(),
  party: z.array(AtUri).max(32).default([]),
  calendar: z.string().max(80).optional(),
  /** The level characters sit down at. Absent means 1. */
  startingLevel: z.number().int().min(1).max(20).optional(),
  /** What characters carry in: the starting kit, or their own equipment. Absent means "starting". */
  gearPolicy: GearPolicy.optional(),
  /** The DM's note to players building a character for this table. */
  characterGuidance: z.string().max(2000).optional(),
  /** How well Bardcast must know the party before it writes a chapter. Absent means `DEFAULT_READINESS`. */
  readiness: ReadinessPreset.optional(),
  /**
   * Optional Atmosphere Group DID (`org.atgrp.*`) for the table running this
   * campaign. When set, the campaign's modality space lives under this DID.
   */
  groupDid: Did.optional(),
  /**
   * The campaign's space in its DM's account, for what the whole table may hear.
   * Absent while their account has none, and then those stay with Antiphony. App state, not in the record.
   */
  space: AtUri.optional(),
  /** Since when nothing new is said, asked or made in it. Everyone in it can still listen. App state, not in the record. */
  endedAt: IsoDateTime.optional(),
  /** Who its DM has taken out: only the DM can let them back in from the chat. App state, and never sent to the party. */
  removed: z.array(Did).optional(),
  /**
   * It's a group's road (docs/play.md, "The road"), not a campaign anybody runs: `dm` is Bardcast itself. Everyone in the
   * group is in it, and it's where they talk while no campaign is running. App state, not in the record.
   */
  road: z.literal(true).optional(),
  createdAt: IsoDateTime,
});
export type Campaign = z.infer<typeof Campaign>;

/** How many campaigns can be running in one chat at once. */
export const MAX_RUNNING = 3;

/** How many groups somebody can have started, and still be in. */
export const MAX_STARTED = 3;

/** Everyone who can hear a campaign. Nobody runs a road. */
export const everyoneIn = ({ dm, party, road }: Pick<Campaign, "dm" | "party" | "road">): Array<`did:${string}`> =>
  [...new Set([...(road ? [] : [dm]), ...party.map((uri) => uri.slice("at://".length))])] as Array<`did:${string}`>;

/** How long a deleted campaign can still be brought back. */
export const DELETED_KEPT_DAYS = 7;

/** When a campaign deleted at `deletedAt` goes for good. */
export const goneForGoodAt = (deletedAt: string): string => new Date(Date.parse(deletedAt) + DELETED_KEPT_DAYS * 24 * 60 * 60 * 1000).toISOString();

/**
 * Chapter pipeline state. The DM is shown "processing" while a chapter is in
 * `writing` or `rendering`; `script_ready` means the speaker-tagged script is
 * written and waiting for DM review/render; `awaiting_input` means generation
 * paused to request a DM decision or more player audio (docs/story-engine.md §2).
 */
export const ChapterStatus = z.enum([
  "drafting",
  "writing",
  "script_ready",
  "rendering",
  "awaiting_input",
  "ready",
  "failed",
]);
export type ChapterStatus = z.infer<typeof ChapterStatus>;

/** Statuses the DM should see surfaced as "audio is processing". */
export const PROCESSING_STATUSES: ReadonlySet<ChapterStatus> = new Set(["writing", "rendering"]);

/** Who may see a chapter: DM-only draft while held/reviewed, or released to the party. */
export const ChapterVisibility = z.enum(["dm_draft", "party"]);
export type ChapterVisibility = z.infer<typeof ChapterVisibility>;

/**
 * One line of a chapter's speaker-tagged script. `speaker` is a character id, or
 * "narrator". The AudioRenderer maps each line to a voice; the readable
 * transcript is a render of these lines (docs/story-engine.md §5).
 */
export const ScriptLine = z.object({
  speaker: z.string().max(120),
  text: z.string().max(10000),
  /** Optional delivery note rendered as a bracket tag on Eleven v4/v3. */
  direction: z.string().max(500).optional(),
  /** False for headings or scene breaks: covered by the script, emitted as silence rather than TTS. */
  spoken: z.boolean().optional(),
  /** Explicit silence to insert after this line, in milliseconds. */
  pauseAfterMs: z.number().int().min(0).max(30_000).optional(),
  /** Optional source paragraph index so timing manifests map back to prose. */
  paragraph: z.number().int().min(0).optional(),
  /** Optional travel/transition music cue (e.g. "travel") for Phase 3 audio splicing. */
  musicCue: z.string().max(80).optional(),
});
export type ScriptLine = z.infer<typeof ScriptLine>;

/** Millisecond-accurate per-segment timing persisted after audio rendering. */
export const ChapterTiming = z.object({
  index: z.number().int().min(0),
  speaker: z.string().max(120),
  paragraph: z.number().int().min(0).optional(),
  spoken: z.boolean(),
  startMs: z.number().int().min(0),
  endMs: z.number().int().min(0),
  characterCount: z.number().int().min(0).optional(),
});
export type ChapterTiming = z.infer<typeof ChapterTiming>;

/** An action staged during chapter scripting and committed once audio rendering reaches `ready`. */
export const StagedChapterAction = CampaignAction.omit({
  campaign: true,
  chapter: true,
  createdAt: true,
});
export type StagedChapterAction = z.infer<typeof StagedChapterAction>;

/**
 * A beat / checkpoint in chapter generation. A `decisionNode` is a point where a
 * character had a real alternative — the backtrack target when a branch reaches a
 * forbidden outcome like a PC death (docs/story-engine.md §4).
 */
export const ChapterBeat = z.object({
  index: z.number().int().min(0),
  summary: z.string().max(2000),
  decisionNode: z.boolean().default(false),
  outcome: Outcome.optional(),
  createdAt: IsoDateTime,
});
export type ChapterBeat = z.infer<typeof ChapterBeat>;

/** Zod mirror of app.bardcast.campaign.chapter. */
export const Chapter = z.object({
  campaign: AtUri,
  index: z.number().int().min(1),
  title: z.string().min(1).max(300),
  /** Speaker-tagged script — the structured form the audio is rendered from. */
  script: z.array(ScriptLine).default([]),
  /** Human-readable rendering of the script. */
  transcript: z.string().max(100000).optional(),
  /** Set once rendered. The blob ref/URL to chapter audio in cloned voices. */
  audioRef: z.string().max(2000).optional(),
  /** Set when the rendered episode audio is published into the campaign's Antiphony space. */
  antiphonyPostUri: AtUri.optional(),
  /** Exact rendered duration in milliseconds (from MP3 frame headers + silence frames). */
  durationMs: z.number().int().min(0).optional(),
  /** Per-segment timing manifest persisted after rendering (powers synced playback & trail animation). */
  timings: z.array(ChapterTiming).optional(),
  /** Antiphony prompt URIs whose party replies were consumed to script this chapter. */
  sourcePrompts: z.array(AtUri).optional(),
  /** Whether players can see this chapter yet. Absent on legacy chapters means `"party"`. */
  visibility: ChapterVisibility.optional(),
  /** Actions resolved during scripting, committed to the append-only log once rendering finishes. */
  pendingActions: z.array(StagedChapterAction).optional(),
  storyDate: StoryDate.optional(),
  status: ChapterStatus,
  /** When writing or voicing last began, so one that never finished can be told apart. App state, not in the record. */
  workStartedAt: IsoDateTime.optional(),
  /** Master seed for this run — reproducibility + branch replay. */
  seed: z.number().int().optional(),
  /** Every roll made while generating this chapter (internal; reproducibility). */
  rollLog: z.array(RollLogEntry).default([]),
  /** Beats/checkpoints (internal; powers backtracking). */
  beats: z.array(ChapterBeat).default([]),
  createdAt: IsoDateTime,
});
export type Chapter = z.infer<typeof Chapter>;

/** What an answer is meant to develop: one of the readiness axes, or just the story. */
export const PromptIntent = z.enum(["story", "sheet", "behavior", "voice"]);
export type PromptIntent = z.infer<typeof PromptIntent>;

/** Who may hear an answer: the whole party, as if said at the table, or only the DM. */
export const HeardBy = z.enum(["party", "dm"]);
export type HeardBy = z.infer<typeof HeardBy>;

/**
 * A prompt the DM sends the party. Bridges to Antiphony: when published, this is
 * backed by a dev.antiphony.audio.post record whose AT-URI is `antiphonyPromptUri`
 * and whose CID is `antiphonyPromptCid`. Bardcast adds the campaign framing and
 * the prompt's narrative intent.
 *
 * The two are set together. Every reply seals the prompt's URI and CID into its
 * StrongRefs, and Antiphony refuses a reply whose CID isn't the prompt's stored
 * one (contract 0.9.0), so a published prompt without its CID can't be answered.
 */
export const Prompt = z.object({
  campaign: AtUri,
  /** Short text of the question, mirrored into the Antiphony prompt title. */
  title: z.string().min(1).max(300),
  /** Scene-setting context the DM speaks/writes. */
  scene: z.string().max(3000).optional(),
  /** Which characters this prompt is aimed at (AT-URIs of profiles). */
  audience: z.array(AtUri).max(32).default([]),
  /** What the answer is meant to develop — drives sheet/behavior/voice growth. */
  intent: PromptIntent.default("story"),
  /**
   * Who may hear the answers: the whole party, as if said at the table, or only
   * the DM. The DM decides when asking, players are told before they record, and
   * it never changes afterwards. Unset on questions asked before the choice
   * existed: nobody was told, so those stay with the DM.
   */
  heardBy: HeardBy.optional(),
  /**
   * Set when only the DM hears the answers: the player, when it's put to them
   * alone, and otherwise the DM. At Antiphony, it's whose whisper space
   * (`whisperSpace`) the question is in, and each player answers a copy in theirs.
   */
  whisperTo: z.string().startsWith("did:").optional(),
  /**
   * Set once it's asked, and what it's known by everywhere: the question's record,
   * in the DM's account or, when that can't have it, at Antiphony.
   */
  antiphonyPromptUri: AtUri.optional(),
  /** That record's CID, set with `antiphonyPromptUri`. Replies name it. */
  antiphonyPromptCid: z.string().min(1).optional(),
  createdAt: IsoDateTime,
}).refine((p) => (p.antiphonyPromptUri === undefined) === (p.antiphonyPromptCid === undefined), {
  message: "antiphonyPromptUri and antiphonyPromptCid are set together",
  path: ["antiphonyPromptCid"],
});
export type Prompt = z.infer<typeof Prompt>;

/** Who has answered a question, by the character ids of the players it asks. Read from Antiphony, never stored. */
export const PromptAnswers = z.object({
  answered: z.array(z.string()),
  waiting: z.array(z.string()),
});
export type PromptAnswers = z.infer<typeof PromptAnswers>;

/** One recorded answer. `audioUrl` is a signed link that expires within the hour: play it, never store it. */
export const PromptAnswer = z.object({
  characterId: z.string(),
  replyUri: z.string(),
  audioUrl: z.string().optional(),
  transcript: z.string().optional(),
  createdAt: z.string(),
});
export type PromptAnswer = z.infer<typeof PromptAnswer>;

/**
 * A player's open line to the DM of one campaign: the standing prompt, in their
 * whisper space, that every secret they tell is a reply to. App state.
 */
export interface Whisper {
  promptUri: string;
  promptCid: string;
  createdAt: string;
}

/** A recording Antiphony has still to delete. App state. */
export interface ToForget {
  uri: string;
  /** Antiphony has the only one. Otherwise it's a working copy of one in somebody's account. */
  onlyCopy: boolean;
}

/**
 * An answer or secret saved in the player's own account, in the campaign's
 * space or their private one with the DM: its URI says which. Antiphony's threads don't show these beside a question it hosts, so
 * Bardcast keeps the list of what each one answers. App state.
 */
export interface KeptAnswer {
  uri: string;
  cid: string;
  player: string;
  createdAt: string;
}

/** A question as clients read it. No `answers` means unknown or no longer in play, never "nobody". */
export const PromptWithAnswers = Prompt.safeExtend({ answers: PromptAnswers.optional() });
export type PromptWithAnswers = z.infer<typeof PromptWithAnswers>;

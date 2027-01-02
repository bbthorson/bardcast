import { z } from "zod";
import { CampaignAction } from "./action.js";
import { AlertKind } from "./alerts.js";
import { Campaign, Chapter, PromptAnswer, PromptIntent, PromptWithAnswers } from "./campaign.js";
import { BehaviorModel, CharacterProfile } from "./character.js";
import { CreationView } from "./creation.js";
import { Failure } from "./failures.js";
import { Host } from "./hosts.js";
import { Place, PlaceForPlayer } from "./place.js";
import { AccountCopy } from "./publication.js";
import { RpgActorImportDraft, RpgActorProfile } from "./rpg-actor.js";
import { SealImprint } from "./seal-imprint.js";
import { Did } from "./ids.js";
import { CampaignSeat, PlayedSeat } from "./seat.js";
import { CharacterSheet } from "./sheet.js";
import { VoiceProfile } from "./voice.js";

/**
 * What the orchestrator answers the app with, one schema per shape. The routes
 * are typed against these (`respond`, services/orchestrator/src/routes/respond.ts)
 * and the app checks what arrives with them (`request`, apps/web/src/request.ts).
 *
 * Never strict: an installed app can stay open for days after a deploy, so a
 * field it doesn't know has to be ignored. For the same reason a new field that
 * the app can do without is optional here.
 */

/** Any answer that isn't a success. `message` is written for people. */
export const ErrorResponse = z.object({ error: z.string(), message: z.string().optional() });

// --- Campaigns ---------------------------------------------------------------

export const CampaignSummary = z.object({ id: z.string(), campaign: Campaign });
export type CampaignSummary = z.infer<typeof CampaignSummary>;

/** A deleted campaign, which its DM can bring back until it goes for good at `goneAt`. */
export const DeletedCampaignSummary = z.object({ id: z.string(), title: z.string(), goneAt: z.string(), isDm: z.boolean() });
export type DeletedCampaignSummary = z.infer<typeof DeletedCampaignSummary>;

export const CampaignsResponse = z.object({
  campaigns: z.array(CampaignSummary),
  /** The ones they ran or played in that have been deleted. */
  deleted: z.array(DeletedCampaignSummary).optional(),
  /** Whether they may start one of their own. */
  mayHost: z.boolean().optional(),
});

/** A group of friends, and the campaigns they play together (docs/chats.md). */
export const ChatSummary = z.object({
  id: z.string(),
  name: z.string(),
  /** Everyone in it, and the character each came as, if they've chosen one. */
  members: z.array(z.object({ did: Did, admin: z.boolean(), handle: z.string().optional(), character: z.object({ id: z.string(), name: z.string() }).optional() })),
  /** Every campaign in it, whether or not they're in that: what it's called, and who's playing. */
  campaigns: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      dm: Did,
      players: z.array(Did),
      endedAt: z.string().optional(),
      /** Who they are in it. Null if they aren't. */
      role: z.enum(["dm", "member"]).nullable(),
      mayJoin: z.boolean(),
    }),
  ),
  /** Whether they may start a campaign in it: not while as many as there can be are running, or if nobody behind it may host. */
  start: z.enum(["yes", "full", "not_hosted"]),
  /** Where they talk while nothing's running (docs/play.md). `open` unless a campaign is: then it can only be read. Missing if it couldn't be found just now, or nobody's been on it. */
  road: z.object({ id: z.string(), open: z.boolean() }).optional(),
  /** The fire its invites open on. */
  fire: z.object({
    /** Whether their character's there. Missing until they've said. */
    mine: z.boolean().optional(),
    /** They've left a line there. */
    line: z.boolean().optional(),
    /** They've been here long enough to be asked. */
    ask: z.boolean(),
    /** Who an invite of theirs would show. */
    there: z.array(z.string()),
  }),
});
export type ChatSummary = z.infer<typeof ChatSummary>;

/** A group just started, and its road, which is where they go next. */
export const StartedGroupResponse = z.object({ chatId: z.string(), campaignId: z.string() });

export const ChatsResponse = z.object({ chats: z.array(ChatSummary) });

export const CampaignDetail = CampaignSummary.extend({
  chapters: z.array(Chapter),
  /** Each player, and their character in this campaign (keyed by their DID if they haven't brought one). */
  party: z.array(
    z.object({ player: z.string(), handle: z.string().optional(), id: z.string(), profile: CharacterProfile.nullable(), imprint: SealImprint.nullish() }),
  ),
  /** The handle they last signed in with, like each player's. Missing until they have opened a campaign since it was kept. */
  dmHandle: z.string().optional(),
  /** The chat it's in, if they're in that, and the other campaigns of theirs running in it. */
  chat: z.object({ id: z.string(), name: z.string(), admin: z.boolean(), others: z.array(z.object({ id: z.string(), title: z.string() })) }).optional(),
  /** It's a group's road, and what's running there instead, if anything is. Of a campaign they're not in, only what it's called. */
  road: z.object({ resting: z.object({ id: z.string(), title: z.string(), mine: z.boolean() }).optional() }).optional(),
  /** For the DM: who they've taken out. */
  removed: z.array(z.object({ did: Did, name: z.string().optional() })).optional(),
  /** What the DM's voice pressed into their seal, if they've pressed one. */
  dmImprint: SealImprint.nullish(),
  /** The last chapter (by index) the signed-in player has played; 0 for none. */
  heardThrough: z.number().int().optional(),
  /** For a player: whether they've said anything here yet. One they've only just answered may not count until it's read. */
  spoken: z.boolean().optional(),
});
export type CampaignDetail = z.infer<typeof CampaignDetail>;

export const RulesResponse = z.object({ campaign: Campaign });

export const InviteResponse = z.object({ code: z.string() });

/** What somebody has recorded in a campaign, counted, before they leave it or are taken out. */
export const LeavingPreview = z.object({
  /** Kept in their own account. */
  inAccount: z.number().int(),
  /** Kept only by Bardcast's audio service, so leaving deletes them for good. */
  onlyHere: z.number().int(),
  /** Some couldn't be counted just now. */
  unsure: z.boolean().optional(),
});
export type LeavingPreview = z.infer<typeof LeavingPreview>;

/** What a whole campaign holds, counted, before its DM deletes it. */
export const DeletingPreview = z.object({
  chapters: z.number().int(),
  /** Everybody's, wherever they're kept. */
  recordings: z.number().int(),
  /** Of those, the ones with no copy in anybody's account. */
  onlyHere: z.number().int(),
  unsure: z.boolean().optional(),
});
export type DeletingPreview = z.infer<typeof DeletingPreview>;

/** What somebody who was in a deleted campaign can still save from it, or have deleted. */
export const DeletedCampaignDetail = DeletedCampaignSummary.extend({
  chapters: z.array(z.object({ id: z.string(), index: z.number().int(), title: z.string() })),
  /** Their own recordings. */
  mine: LeavingPreview,
  /** The DM's own questions in the DM's account. */
  questions: z.number().int(),
});
export type DeletedCampaignDetail = z.infer<typeof DeletedCampaignDetail>;

/** What an invite shows anyone who has it, before they sign in (docs/onboarding.md). Nothing else may. */
export const AtTheFire = z.object({
  group: z.string(),
  /** The handle of whoever sent it. */
  from: z.string().optional(),
  /** Characters whose players have said yes. `place` is how they look: their colour and clothes. */
  friends: z.array(
    z.object({
      name: z.string(),
      place: z.number().int(),
      /** What they've left for whoever comes next. Played with `id`; its words can be a moment behind. */
      line: z.object({ id: z.string(), words: z.string().optional() }).optional(),
    }),
  ),
});
export type AtTheFire = z.infer<typeof AtTheFire>;

/** Where an invite leads, before joining: a chat, and the campaign running in it if there's just the one. */
export const InvitePreview = z.object({
  chatId: z.string(),
  campaignId: z.string().optional(),
  /** The campaign's, or without one the chat's. */
  title: z.string(),
  startingLevel: z.number().int().optional(),
  /** The DM's note to players choosing who to bring. */
  characterGuidance: z.string().optional(),
});
export type InvitePreview = z.infer<typeof InvitePreview>;

export const JoinResponse = z.object({
  chatId: z.string(),
  /** The campaign they're in now too, if there was one to join. */
  campaignId: z.string().optional(),
  campaign: Campaign.optional(),
  /** Set when they brought someone. */
  characterId: z.string().optional(),
});

// --- Characters --------------------------------------------------------------

/** One of the player's own characters that can take a seat. */
export const OwnCharacter = z.object({
  id: z.string(),
  profile: CharacterProfile,
  level: z.number().int(),
  sheet: CharacterSheet,
  /** Absent when it can't be put there at all. */
  account: AccountCopy.optional(),
});
export type OwnCharacter = z.infer<typeof OwnCharacter>;

export const AccountCopyResponse = z.object({ account: AccountCopy });

export const OwnCharactersResponse = z.object({ characters: z.array(OwnCharacter) });

export const CharacterActionEntry = z.object({
  uri: z.string(),
  action: CampaignAction,
  chapterTitle: z.string().optional(),
  storyDate: z.string().optional(),
});
export type CharacterActionEntry = z.infer<typeof CharacterActionEntry>;

export const CharacterDetail = z.object({
  characterId: z.string(),
  profile: CharacterProfile,
  /** The handle their player last signed in with. Missing if they haven't opened a campaign since. */
  handle: z.string().optional(),
  /** The player's own sheet, the same in every campaign. */
  sheet: CharacterSheet.nullable(),
  /** This campaign's seat: the sheet as played here, and what replies here taught us. */
  seat: CampaignSeat.nullable(),
  /** Derived combat/sheet numbers as played in this campaign. */
  played: PlayedSeat.nullish(),
  behavior: BehaviorModel.nullable(),
  voice: VoiceProfile.nullable(),
  /** What their player's voice pressed into their seal. */
  imprint: SealImprint.nullish(),
  /** Append-only campaign actions involving this character. */
  actions: z.array(CharacterActionEntry).optional(),
});
export type CharacterDetail = z.infer<typeof CharacterDetail>;

export const SealResponse = z.object({ imprint: SealImprint.nullable() });

/** What they've already been shown about the chat (lessons.ts). Any string: an app can be older than the list. */
export const LessonsResponse = z.object({ learned: z.array(z.string()) });

export const VoiceResponse = z.object({ profile: VoiceProfile.nullable() });

export const TrainVoiceResponse = z.object({
  profile: VoiceProfile,
  /** False when there are no recordings yet: the voice is built from the first one. */
  trained: z.boolean(),
  sampleCount: z.number().int(),
});
export type TrainVoiceResponse = z.infer<typeof TrainVoiceResponse>;

export const RpgActorLookup = z.object({ actor: RpgActorProfile.nullable(), importDraft: RpgActorImportDraft.nullable() });
export type RpgActorLookup = z.infer<typeof RpgActorLookup>;

export const RpgActorImportResponse = z.object({ characterId: z.string(), profile: CharacterProfile, notes: z.array(z.string()) });

export const RpgActorSyncResponse = z.object({
  characterId: z.string(),
  synced: z.array(z.object({ uri: z.string(), cid: z.string(), system: z.string() })),
});

// --- Session zero ------------------------------------------------------------

export const CreationsResponse = z.object({ creations: z.array(CreationView) });

export const ConfirmedCreation = CreationView.extend({ characterId: z.string() });

export const DiscardedResponse = z.object({ ok: z.literal(true) });

export const QuestionAudioResponse = z.object({ url: z.string() });

// --- Questions and answers ---------------------------------------------------

export const PromptsResponse = z.object({ prompts: z.array(PromptWithAnswers) });

/** An idea for the DM's next question. */
export const PromptSuggestion = z.object({
  title: z.string(),
  scene: z.string(),
  /** Which character the prompt is aimed at (empty string for whole party). */
  characterId: z.string(),
  /** Which readiness axis it's meant to advance. */
  intent: PromptIntent,
  /** Why the system is suggesting this now. */
  rationale: z.string(),
});
export type PromptSuggestion = z.infer<typeof PromptSuggestion>;

export const SuggestionsResponse = z.object({ suggestions: z.array(PromptSuggestion) });

export const AnswersResponse = z.object({ answers: z.array(PromptAnswer) });

export const SecretsResponse = z.object({ secrets: z.array(PromptAnswer) });

export const SentResponse = z.object({ replyUri: z.string() });

export const SyncRepliesResponse = z.object({ promptsChecked: z.number().int(), charactersSynced: z.number().int() });
export type SyncRepliesResponse = z.infer<typeof SyncRepliesResponse>;

// --- Places ------------------------------------------------------------------

/** What the DM is told about the place. */
export const PlaceResponse = z.object({ place: Place });

/** What a player is told: nothing until the DM opens it. */
export const PlayerPlaceResponse = z.object({ place: PlaceForPlayer.nullable() });

// --- Chapters ----------------------------------------------------------------

export const RenderedChapterResponse = z.object({ chapter: Chapter, chapterId: z.string() });

/** A chapter's script, and what voicing it would take. */
export const ChapterScriptResponse = RenderedChapterResponse.extend({
  renderPlan: z.object({
    spokenCount: z.number().int(),
    totalCharacters: z.number().int(),
    bySpeaker: z.record(
      z.string(),
      z.object({ segments: z.number().int(), characters: z.number().int(), voiceId: z.string().optional(), modelId: z.string().optional() }),
    ),
  }),
});

// --- Alerts and failures -----------------------------------------------------

export const AlertsSetup = z.object({
  /** What a browser subscribes with. Null if Bardcast isn't set up to send alerts. */
  publicKey: z.string().nullable(),
  /** Whether this player runs Bardcast. */
  operator: z.boolean(),
});
export type AlertsSetup = z.infer<typeof AlertsSetup>;

export const DeviceResponse = z.object({ kinds: z.array(AlertKind) });

/** Who may host, for whoever runs Bardcast. */
export const HostsResponse = z.object({ hosts: z.array(Host) });

export const FailuresResponse = z.object({ failures: z.array(Failure) });

import type {
  BehaviorModel,
  CampaignAction,
  Campaign,
  Chapter,
  CharacterProfile,
  CampaignSeat,
  CharacterSheet,
  Creation,
  Place,
  Prompt,
  Failure,
  FailureKind,
  Host,
  Publication,
  PushSubscription,
  SealImprint,
  StrongRef,
  VoiceProfile,
  KeptAnswer,
  TalkNote,
  ToForget,
  Whisper,
} from "@bardcast/domain";

export interface SheetVersion {
  ref: StrongRef;
  sheet: CharacterSheet;
}

/** Whose a space at Antiphony is: what they and the DM say alone in a campaign, or without one, their making of a character. */
export interface SpaceOwner {
  did: string;
  campaignId?: string;
}

export interface StoredCreation {
  id: string;
  creation: Creation;
}

/** A campaign its DM has deleted, which can still be brought back. */
export interface DeletedCampaign {
  id: string;
  campaign: Campaign;
  deletedAt: string;
  /** The DM has had their questions deleted from their own account since. */
  questionsGone: boolean;
}

/** A way into a chat. */
export interface Invite {
  code: string;
  chatId: string;
  createdBy: string;
  createdAt: string;
}

export interface ChatMember {
  did: string;
  /** Looks after the chat. It says nothing about its campaigns. */
  admin: boolean;
  /** The character they came as, if they've chosen one. */
  character?: string;
  /** Whether that character may be seen by whoever opens an invite (use-cases/fire.ts). Missing until they've said. */
  atFire?: boolean;
  /** What they've said there, at Antiphony. */
  fireLine?: { uri: string; at: string };
  joinedAt: string;
}

/** A group of friends and the campaigns they play (docs/chats.md). */
export interface Chat {
  id: string;
  name: string;
  /** Whoever started it. If they may host, anyone in it may start a campaign (use-cases/hosts.ts). */
  startedBy: string;
  createdAt: string;
  members: ChatMember[];
}

export interface ChatWithCampaigns extends Chat {
  /** The id of every campaign in it, deleted ones too. */
  campaigns: string[];
}

/**
 * Persistence port. The source-of-truth campaign/character STATE lives here.
 * The AT-Proto record layer (lexicons/) is a derived projection of this state,
 * never the other way around (see CLAUDE.md, supper_club ARCHITECTURE.md §2).
 *
 * Keys are stable local ids (`char.*`, `campaign.*`) that map to DIDs.
 */
export interface Store {
  // campaigns
  /** Null for a deleted one too, so nothing has to remember to check (use-cases/deleting.ts). */
  getCampaign(id: string): Promise<Campaign | null>;
  /** Never brings back a deleted one: whoever saves it may have read it before it was. */
  putCampaign(id: string, campaign: Campaign): Promise<void>;
  /** Without the deleted ones. */
  listCampaigns(filter?: { did?: string }): Promise<Array<{ id: string; campaign: Campaign }>>;
  /** Hide a campaign everywhere but in the two below. Deleting it again keeps the first date. */
  markCampaignDeleted(id: string, deletedAt: string): Promise<void>;
  /** Bring it back as it was. */
  unmarkCampaignDeleted(id: string): Promise<void>;
  /** Only if it's deleted. */
  getDeletedCampaign(id: string): Promise<DeletedCampaign | null>;
  /** The DM's questions are gone from their account. Forgotten if it's brought back. */
  markQuestionsGone(id: string): Promise<void>;
  /** The deleted ones this person ran or played in, latest first. */
  listDeletedCampaigns(did: string): Promise<DeletedCampaign[]>;
  /** Everybody's that were deleted before this. */
  listDeletedBefore(before: string): Promise<DeletedCampaign[]>;
  /**
   * Delete a campaign and everything kept about it, all at once, for good. Its chat
   * stays, unless there's nobody and nothing left in that. Only
   * use-cases/delete-for-good.ts does: these rows say what else there is to delete.
   */
  forgetCampaign(id: string): Promise<void>;

  // chats: who's together, apart from what they play
  /**
   * Put this campaign in a chat, making that if it isn't there, unless the campaign has one already. All
   * or nothing, and whoever's second changes nothing: two may try at once.
   */
  startChat(chat: Chat, campaignId: string): Promise<void>;
  /** The chat a campaign is in. */
  getChatOf(campaignId: string): Promise<string | null>;
  getChat(id: string): Promise<ChatWithCampaigns | null>;
  /** The chats this person is in, newest first. */
  listChats(did: string): Promise<ChatWithCampaigns[]>;
  /** Somebody already in it stays as they were, unless they hadn't come as anybody yet. */
  addChatMember(chatId: string, member: ChatMember): Promise<void>;
  deleteChatMember(chatId: string, did: string): Promise<void>;
  setChatAdmin(chatId: string, did: string, admin: boolean): Promise<void>;
  /** Forgotten when they leave, so coming back they're asked again. */
  setAtFire(chatId: string, did: string, atFire: boolean): Promise<void>;
  /** Null takes it down. Only our note of it: Antiphony is told to delete the recording (use-cases/fire.ts). */
  setFireLine(chatId: string, did: string, line: { uri: string; at: string } | null): Promise<void>;
  renameChat(chatId: string, name: string): Promise<void>;
  /** The chat, its members and its invites. The caller has checked there are no campaigns in it. */
  deleteChat(chatId: string): Promise<void>;
  /** Campaigns from before there were chats, deleted ones too. */
  listCampaignsWithoutChat(limit: number): Promise<Array<{ id: string; campaign: Campaign }>>;

  // invites
  createInvite(invite: Invite): Promise<void>;
  getInvite(code: string): Promise<Invite | null>;
  /** Every invite to a chat. */
  deleteInvites(chatId: string): Promise<void>;

  // characters and their derived signal
  getCharacter(id: string): Promise<CharacterProfile | null>;
  putCharacter(id: string, profile: CharacterProfile): Promise<void>;
  /**
   * Player-owned sheet versions. Immutable: a version is written once and
   * never updated (putSheetVersion rejects a URI it already holds). The
   * profile's `sheet` ref says which version is current; use-cases/sheets.ts
   * is the only writer.
   */
  putSheetVersion(characterId: string, ref: StrongRef, sheet: CharacterSheet): Promise<void>;
  getSheetVersion(uri: string): Promise<SheetVersion | null>;
  /** Every version of a character's sheet, oldest first. */
  listSheetVersions(characterId: string): Promise<SheetVersion[]>;
  /** A character's seat at one campaign, branched from their sheet. */
  getSeat(campaignId: string, characterId: string): Promise<CampaignSeat | null>;
  putSeat(campaignId: string, characterId: string, seat: CampaignSeat): Promise<void>;
  listSeats(campaignId: string): Promise<Array<{ characterId: string; seat: CampaignSeat }>>;

  /**
   * The campaign's action log. Append-only: an action is written once and
   * never updated (putAction rejects a URI it already holds). Written only by
   * use-cases/actions.ts, when a chapter's actions are committed.
   */
  putAction(campaignId: string, uri: string, action: CampaignAction): Promise<void>;
  /** In the order they happened: by createdAt, then URI (a TID, so time-ordered). */
  listActions(campaignId: string): Promise<Array<{ uri: string; action: CampaignAction }>>;
  getBehavior(characterId: string): Promise<BehaviorModel | null>;
  putBehavior(characterId: string, behavior: BehaviorModel): Promise<void>;
  getVoice(characterId: string): Promise<VoiceProfile | null>;
  putVoice(characterId: string, voice: VoiceProfile): Promise<void>;

  /** What a player agreed to about a character's copy in their own account, and how far it's got. */
  getPublication(characterId: string): Promise<Publication | null>;
  putPublication(characterId: string, publication: Publication): Promise<void>;
  /** Characters not in their account yet and due another try by `now`, longest waiting first. */
  listDuePublications(now: string, limit: number): Promise<string[]>;

  // character creation (session zero). App state, never projected to records.
  getCreation(id: string): Promise<Creation | null>;
  putCreation(id: string, creation: Creation): Promise<void>;
  deleteCreation(id: string): Promise<void>;
  /** A player's creations, newest first. */
  listCreations(playerDid: string): Promise<StoredCreation[]>;

  // chapters and prompts
  listChapters(campaignId: string): Promise<Chapter[]>;
  putChapter(id: string, chapter: Chapter): Promise<void>;
  /** Chapters in any campaign that say they're being written or voiced now. */
  listWorkingChapters(): Promise<Array<{ id: string; chapter: Chapter }>>;
  listPrompts(campaignId: string): Promise<Prompt[]>;
  putPrompt(id: string, prompt: Prompt): Promise<void>;
  getPrompt(id: string): Promise<Prompt | null>;
  /** A campaign's places, in order. App state: what's in one that players haven't been shown stays with the DM. */
  listPlaces(campaignId: string): Promise<Place[]>;
  putPlace(campaignId: string, place: Place): Promise<void>;
  /** The last chapter (by index) a player has played in a campaign; 0 for none. */
  getHeard(campaignId: string, playerDid: string): Promise<number>;
  /** Only ever moves forward: replaying an old episode doesn't make newer ones new again. */
  putHeard(campaignId: string, playerDid: string, chapterIndex: number): Promise<void>;
  /** The handles these people last signed in with, by DID. Whoever isn't known is left out. */
  getHandles(dids: string[]): Promise<Map<string, string>>;
  /** Keep a handle from a sign-in, unless a later sign-in gave another. Returns the one that's kept. */
  keepHandle(did: string, handle: string, signedInAt: string): Promise<string>;
  /** What a player's voice pressed into their seal, or null until they've pressed one. */
  getSealImprint(playerDid: string): Promise<SealImprint | null>;
  putSealImprint(playerDid: string, imprint: SealImprint): Promise<void>;
  /** What they've been shown about how the chat works. */
  getLessons(playerDid: string): Promise<string[]>;
  learnLesson(playerDid: string, lesson: string): Promise<void>;
  /** Alerts on for this device. A device belongs to whoever turned them on last. */
  putPushSubscription(playerDid: string, subscription: PushSubscription): Promise<void>;
  listPushSubscriptions(playerDid: string): Promise<PushSubscription[]>;
  /** Only the player's own device: someone else's endpoint is left alone. */
  deletePushSubscription(playerDid: string, endpoint: string): Promise<void>;
  /** What has gone wrong since it was last cleared, latest first: one row per kind. */
  listFailures(): Promise<Failure[]>;
  putFailure(failure: Failure): Promise<void>;
  deleteFailure(kind: FailureKind): Promise<void>;
  /** Who may host, earliest first. */
  listHosts(): Promise<Host[]>;
  isHost(did: string): Promise<boolean>;
  putHost(host: Host): Promise<void>;
  deleteHost(did: string): Promise<void>;
  /** The other copies of a question, by whose each is (use-cases/private-questions.ts). */
  listQuestionCopies(promptUri: string): Promise<Map<string, Whisper>>;
  /** Keep this copy unless they already have one. Returns the one that's kept. */
  claimQuestionCopy(promptUri: string, whose: string, copy: Whisper): Promise<Whisper>;
  /** A player's private space with their DM, in the DM's account, once there is one (use-cases/campaign-space.ts). */
  getPrivateSpace(campaignId: string, playerDid: string): Promise<string | null>;
  /** Keep this one unless they already have one. Returns the one that's kept. */
  claimPrivateSpace(campaignId: string, playerDid: string, space: string): Promise<string>;
  /** Whose a private space is. Its address doesn't say. */
  findPrivateSpace(space: string): Promise<{ campaignId: string; did: string } | null>;
  /** Every one a campaign has had, those of players who've left included. */
  listPrivateSpaces(campaignId: string): Promise<Array<{ did: string; space: string }>>;
  /**
   * The key of a player's space at Antiphony (use-cases/antiphony-spaces.ts): keep
   * this one unless they already have one. Returns the one that's kept.
   */
  claimSpaceKey(whose: SpaceOwner, key: string): Promise<string>;
  /** Whose space at Antiphony has this key. The key doesn't say. */
  findSpaceKey(key: string): Promise<SpaceOwner | null>;
  /** Every one a campaign has had, those of players who've left included. */
  listSpaceKeys(campaignId: string): Promise<Array<{ did: string; key: string }>>;
  deleteSpaceKey(key: string): Promise<void>;
  /** A player's open line to a campaign's DM, once they've used it. Never among `listPrompts`. */
  getWhisper(campaignId: string, playerDid: string): Promise<Whisper | null>;
  /** Keep this line unless the player already has one. Returns the one that's kept. */
  claimWhisper(campaignId: string, playerDid: string, whisper: Whisper): Promise<Whisper>;
  /** All of a campaign's, by whose each is: a player's DID, or the name of one everybody uses (use-cases/talk.ts). */
  listWhispers(campaignId: string): Promise<Array<{ whose: string; whisper: Whisper }>>;
  /** The answers to a question that are in the players' own accounts, oldest first; without one, the secrets (use-cases/campaign-space.ts). */
  listKeptAnswers(campaignId: string, promptUri?: string): Promise<KeptAnswer[]>;
  /** All of one player's, whatever they answer. */
  listKeptBy(campaignId: string, playerDid: string): Promise<KeptAnswer[]>;
  /** The campaign one of those was said in, and the question it answers unless it's a secret. */
  findKeptAnswer(uri: string): Promise<{ campaignId: string; promptUri?: string } | null>;
  putKeptAnswer(campaignId: string, promptUri: string | undefined, answer: KeptAnswer): Promise<void>;
  deleteKeptAnswer(uri: string): Promise<void>;
  /** What people have said under a campaign's posts, oldest first (use-cases/chat.ts). */
  listTalk(campaignId: string): Promise<TalkNote[]>;
  putTalk(campaignId: string, note: TalkNote): Promise<void>;
  deleteTalk(uri: string): Promise<void>;
  /** Recordings Antiphony has still to delete, longest waiting first (use-cases/forgetting.ts). */
  listToForget(limit: number): Promise<ToForget[]>;
  putToForget(recording: ToForget, addedAt: string): Promise<void>;
  deleteToForget(uri: string): Promise<void>;
  /** Campaigns Bouncer has still to hear about, longest waiting first (use-cases/access-changes.ts). */
  listAccessChanges(limit: number): Promise<string[]>;
  putAccessChange(campaignId: string, at: string): Promise<void>;
  deleteAccessChange(campaignId: string): Promise<void>;
}

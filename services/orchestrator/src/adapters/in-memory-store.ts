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
import { PROCESSING_STATUSES } from "@bardcast/domain";
import type { Chat, ChatMember, ChatWithCampaigns, DeletedCampaign, Invite, SheetVersion, SpaceOwner, Store, StoredCreation } from "../ports/store.js";

/**
 * In-memory Store — the default adapter for local dev and tests. Swap for a
 * Firestore/Postgres adapter in production (see CLAUDE.md ports & adapters).
 */
export class InMemoryStore implements Store {
  private campaigns = new Map<string, Campaign>();
  private deletedCampaigns = new Map<string, { deletedAt: string; questionsGone: boolean }>();
  private chats = new Map<string, Chat>();
  /** The chat each campaign is in. */
  private chatOf = new Map<string, string>();
  private characters = new Map<string, CharacterProfile>();
  /** Keyed by version URI. Insert-only: versions are immutable. */
  private sheetVersions = new Map<string, SheetVersion & { characterId: string }>();
  private seats = new Map<string, CampaignSeat>();
  private actions = new Map<string, { campaignId: string; uri: string; action: CampaignAction }>();
  private behaviors = new Map<string, BehaviorModel>();
  private voices = new Map<string, VoiceProfile>();
  private chapters = new Map<string, Chapter>();
  private prompts = new Map<string, Prompt>();
  private places = new Map<string, Place>();
  private whispers = new Map<string, Whisper>();
  private talk: Array<{ campaignId: string; note: TalkNote }> = [];
  private keptAnswers: Array<{ campaignId: string; promptUri: string | undefined; answer: KeptAnswer }> = [];
  private accessChanges = new Map<string, string>();
  private toForget = new Map<string, { recording: ToForget; addedAt: string }>();
  private imprints = new Map<string, SealImprint>();
  private lessons = new Map<string, Set<string>>();
  private handles = new Map<string, { handle: string; signedInAt: string }>();
  private heard = new Map<string, number>();
  private privateSpaces = new Map<string, string>();
  private spaceKeys = new Map<string, SpaceOwner>();
  private questionCopies = new Map<string, Map<string, Whisper>>();
  private publications = new Map<string, Publication>();
  private hosts = new Map<string, Host>();
  private failures = new Map<FailureKind, Failure>();
  private devices = new Map<string, { playerDid: string; subscription: PushSubscription }>();
  private invites = new Map<string, Invite>();
  private creations = new Map<string, Creation>();

  async getCampaign(id: string) {
    return this.deletedCampaigns.has(id) ? null : (this.campaigns.get(id) ?? null);
  }
  async putCampaign(id: string, campaign: Campaign) {
    this.campaigns.set(id, campaign);
  }
  async listCampaigns(filter?: { did?: string }) {
    const list: Array<{ id: string; campaign: Campaign }> = [];
    for (const [id, campaign] of this.campaigns.entries()) {
      if (this.deletedCampaigns.has(id)) continue;
      if (!filter?.did) {
        list.push({ id, campaign });
      } else {
        const isDm = campaign.dm === filter.did;
        const isParty = campaign.party.includes(`at://${filter.did}`);
        if (isDm || isParty) {
          list.push({ id, campaign });
        }
      }
    }
    return list;
  }
  async markCampaignDeleted(id: string, deletedAt: string) {
    if (!this.deletedCampaigns.has(id)) this.deletedCampaigns.set(id, { deletedAt, questionsGone: false });
  }
  async markQuestionsGone(id: string) {
    const gone = this.deletedCampaigns.get(id);
    if (gone) gone.questionsGone = true;
  }
  async unmarkCampaignDeleted(id: string) {
    this.deletedCampaigns.delete(id);
  }
  async getDeletedCampaign(id: string): Promise<DeletedCampaign | null> {
    const campaign = this.campaigns.get(id);
    const gone = this.deletedCampaigns.get(id);
    return campaign && gone ? { id, campaign, ...gone } : null;
  }
  async listDeletedCampaigns(did: string) {
    const all = await Promise.all([...this.deletedCampaigns.keys()].map((id) => this.getDeletedCampaign(id)));
    return all.flatMap((d) => (d && (d.campaign.dm === did || d.campaign.party.includes(`at://${did}`)) ? [d] : [])).sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  }

  async listDeletedBefore(before: string) {
    const all = await Promise.all([...this.deletedCampaigns.keys()].map((id) => this.getDeletedCampaign(id)));
    return all.flatMap((d) => (d && d.deletedAt < before ? [d] : []));
  }
  async forgetCampaign(id: string) {
    for (const p of await this.listPrompts(id)) this.questionCopies.delete(p.antiphonyPromptUri ?? "");
    for (const rows of [this.seats, this.places, this.heard, this.privateSpaces, this.whispers] as Array<Map<string, unknown>>) for (const key of rows.keys()) if (key.startsWith(`${id}/`)) rows.delete(key);
    for (const rows of [this.chapters, this.prompts]) for (const [key, { campaign }] of rows) if (campaign === `at://${id}` || campaign === id) rows.delete(key);
    for (const [uri, { campaignId }] of this.actions) if (campaignId === id) this.actions.delete(uri);
    for (const { key } of await this.listSpaceKeys(id)) this.spaceKeys.delete(key);
    this.talk = this.talk.filter((t) => t.campaignId !== id);
    this.keptAnswers = this.keptAnswers.filter((k) => k.campaignId !== id);
    const chat = this.chatOf.get(id);
    this.chatOf.delete(id);
    if (chat && ![...this.chatOf.values()].includes(chat) && !this.chats.get(chat)?.members.length) await this.deleteChat(chat);
    for (const rows of [this.accessChanges, this.deletedCampaigns, this.campaigns] as Array<Map<string, unknown>>) rows.delete(id);
  }

  async startChat(chat: Chat, campaignId: string) {
    if (this.chatOf.has(campaignId)) return;
    this.chatOf.set(campaignId, chat.id);
    if (!this.chats.has(chat.id)) this.chats.set(chat.id, { ...chat, members: [...chat.members] });
  }
  async getChatOf(campaignId: string) {
    return this.chatOf.get(campaignId) ?? null;
  }
  async getChat(id: string) {
    const chat = this.chats.get(id);
    return chat ? this.withCampaigns(chat) : null;
  }
  async listChats(did: string) {
    return [...this.chats.values()]
      .filter((chat) => chat.members.some((m) => m.did === did))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
      .map((chat) => this.withCampaigns(chat));
  }
  private withCampaigns(chat: Chat): ChatWithCampaigns {
    return {
      ...chat,
      members: [...chat.members].sort((a, b) => Number(b.admin) - Number(a.admin) || a.joinedAt.localeCompare(b.joinedAt) || a.did.localeCompare(b.did)),
      campaigns: [...this.chatOf].flatMap(([id, of]) => (of === chat.id ? [id] : [])).sort(),
    };
  }
  async addChatMember(chatId: string, member: ChatMember) {
    const chat = this.chats.get(chatId);
    if (!chat) return;
    const was = chat.members.find((m) => m.did === member.did);
    if (!was) chat.members.push({ ...member });
    else if (member.character && !was.character) was.character = member.character;
  }
  async deleteChatMember(chatId: string, did: string) {
    const chat = this.chats.get(chatId);
    if (chat) chat.members = chat.members.filter((m) => m.did !== did);
  }
  async setChatAdmin(chatId: string, did: string, admin: boolean) {
    const member = this.chats.get(chatId)?.members.find((m) => m.did === did);
    if (member) member.admin = admin;
  }
  async setAtFire(chatId: string, did: string, atFire: boolean) {
    const member = this.chats.get(chatId)?.members.find((m) => m.did === did);
    if (member) member.atFire = atFire;
  }
  async setFireLine(chatId: string, did: string, line: { uri: string; at: string } | null) {
    const member = this.chats.get(chatId)?.members.find((m) => m.did === did);
    if (!member) return;
    if (line) member.fireLine = line;
    else delete member.fireLine;
  }
  async renameChat(chatId: string, name: string) {
    const chat = this.chats.get(chatId);
    if (chat) chat.name = name;
  }
  async deleteChat(chatId: string) {
    await this.deleteInvites(chatId);
    for (const key of this.whispers.keys()) if (key.startsWith(`${chatId}/`)) this.whispers.delete(key);
    this.chats.delete(chatId);
  }
  async listCampaignsWithoutChat(limit: number) {
    return [...this.campaigns].flatMap(([id, campaign]) => (this.chatOf.has(id) ? [] : [{ id, campaign }])).slice(0, limit);
  }

  async createInvite(invite: Invite) {
    if (this.invites.has(invite.code)) {
      throw new Error(`Invite code ${invite.code} already exists`);
    }
    this.invites.set(invite.code, invite);
  }
  async getInvite(code: string): Promise<Invite | null> {
    return this.invites.get(code) ?? null;
  }
  async deleteInvites(chatId: string) {
    for (const [code, invite] of this.invites) if (invite.chatId === chatId) this.invites.delete(code);
  }

  async getCharacter(id: string) {
    return this.characters.get(id) ?? null;
  }
  async putCharacter(id: string, profile: CharacterProfile) {
    this.characters.set(id, profile);
  }
  async putSheetVersion(characterId: string, ref: StrongRef, sheet: CharacterSheet) {
    if (this.sheetVersions.has(ref.uri)) throw new Error(`sheet version ${ref.uri} already exists; versions are immutable`);
    this.sheetVersions.set(ref.uri, { characterId, ref, sheet });
  }
  async getSheetVersion(uri: string) {
    const v = this.sheetVersions.get(uri);
    return v ? { ref: v.ref, sheet: v.sheet } : null;
  }
  async listSheetVersions(characterId: string) {
    return [...this.sheetVersions.values()]
      .filter((v) => v.characterId === characterId)
      .map(({ ref, sheet }) => ({ ref, sheet }));
  }
  async getSeat(campaignId: string, characterId: string) {
    return this.seats.get(`${campaignId}/${characterId}`) ?? null;
  }
  async putSeat(campaignId: string, characterId: string, seat: CampaignSeat) {
    this.seats.set(`${campaignId}/${characterId}`, seat);
  }
  async listSeats(campaignId: string) {
    const prefix = `${campaignId}/`;
    return [...this.seats.entries()]
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, seat]) => ({ characterId: key.slice(prefix.length), seat }));
  }
  async putAction(campaignId: string, uri: string, action: CampaignAction) {
    if (this.actions.has(uri)) throw new Error(`action ${uri} already exists; the log is append-only`);
    this.actions.set(uri, { campaignId, uri, action });
  }
  async listActions(campaignId: string) {
    return [...this.actions.values()]
      .filter((a) => a.campaignId === campaignId)
      .sort((a, b) => a.action.createdAt.localeCompare(b.action.createdAt) || a.uri.localeCompare(b.uri))
      .map(({ uri, action }) => ({ uri, action }));
  }
  async getBehavior(characterId: string) {
    return this.behaviors.get(characterId) ?? null;
  }
  async putBehavior(characterId: string, behavior: BehaviorModel) {
    this.behaviors.set(characterId, behavior);
  }
  async getVoice(characterId: string) {
    return this.voices.get(characterId) ?? null;
  }
  async putVoice(characterId: string, voice: VoiceProfile) {
    this.voices.set(characterId, voice);
  }
  async getCreation(id: string) {
    return this.creations.get(id) ?? null;
  }
  async putCreation(id: string, creation: Creation) {
    this.creations.set(id, creation);
  }
  async deleteCreation(id: string) {
    this.creations.delete(id);
  }
  async listCreations(playerDid: string): Promise<StoredCreation[]> {
    return [...this.creations.entries()]
      .filter(([, c]) => c.player === playerDid)
      .sort(([ia, a], [ib, b]) => b.createdAt.localeCompare(a.createdAt) || ib.localeCompare(ia))
      .map(([id, creation]) => ({ id, creation }));
  }
  async listChapters(campaignId: string) {
    return [...this.chapters.values()]
      .filter((c) => c.campaign === `at://${campaignId}`)
      .sort((a, b) => a.index - b.index);
  }
  async putChapter(id: string, chapter: Chapter) {
    this.chapters.set(id, chapter);
  }
  async listPrompts(campaignId: string): Promise<Prompt[]> {
    return [...this.prompts.values()]
      .filter((p) => p.campaign === `at://${campaignId}` || p.campaign === campaignId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
  async putPrompt(id: string, prompt: Prompt) {
    const existing = this.prompts.get(id);
    if (existing && existing.campaign !== prompt.campaign) {
      throw new Error(`Prompt ${id} belongs to another campaign`);
    }
    this.prompts.set(id, prompt);
  }
  async getPrompt(id: string) {
    return this.prompts.get(id) ?? null;
  }
  async listPlaces(campaignId: string) {
    return [...this.places.values()].filter((p) => p.campaign === `at://${campaignId}`).sort((a, b) => a.index - b.index);
  }
  async putPlace(campaignId: string, place: Place) {
    this.places.set(`${campaignId}/${place.index}`, structuredClone(place));
  }
  async getHeard(campaignId: string, playerDid: string) {
    return this.heard.get(`${campaignId}/${playerDid}`) ?? 0;
  }
  async putHeard(campaignId: string, playerDid: string, chapterIndex: number) {
    this.heard.set(`${campaignId}/${playerDid}`, Math.max(chapterIndex, await this.getHeard(campaignId, playerDid)));
  }
  async getHandles(dids: string[]) {
    return new Map(
      dids.flatMap((did) => {
        const known = this.handles.get(did);
        return known ? [[did, known.handle] as const] : [];
      }),
    );
  }
  async keepHandle(did: string, handle: string, signedInAt: string) {
    const known = this.handles.get(did);
    if (known && known.signedInAt > signedInAt) return known.handle;
    this.handles.set(did, { handle, signedInAt });
    return handle;
  }
  async getSealImprint(playerDid: string) {
    return this.imprints.get(playerDid) ?? null;
  }
  async getLessons(playerDid: string) {
    return [...(this.lessons.get(playerDid) ?? [])];
  }
  async learnLesson(playerDid: string, lesson: string) {
    this.lessons.set(playerDid, new Set(this.lessons.get(playerDid)).add(lesson));
  }
  async putSealImprint(playerDid: string, imprint: SealImprint) {
    this.imprints.set(playerDid, imprint);
  }
  async listWorkingChapters() {
    return [...this.chapters].filter(([, c]) => PROCESSING_STATUSES.has(c.status)).map(([id, chapter]) => ({ id, chapter }));
  }
  async getPublication(characterId: string) {
    return this.publications.get(characterId) ?? null;
  }
  async putPublication(characterId: string, publication: Publication) {
    this.publications.set(characterId, publication);
  }
  async listDuePublications(now: string, limit: number) {
    return [...this.publications]
      .filter(([, p]) => p.state !== "done" && p.retryAt <= now)
      .sort(([, a], [, b]) => a.retryAt.localeCompare(b.retryAt))
      .slice(0, limit)
      .map(([id]) => id);
  }
  async listFailures() {
    return [...this.failures.values()].sort((a, b) => b.lastAt.localeCompare(a.lastAt));
  }
  async putFailure(failure: Failure) {
    this.failures.set(failure.kind, failure);
  }
  async deleteFailure(kind: FailureKind) {
    this.failures.delete(kind);
  }
  async listHosts() {
    return [...this.hosts.values()].sort((a, b) => a.addedAt.localeCompare(b.addedAt));
  }
  async isHost(did: string) {
    return this.hosts.has(did);
  }
  async putHost(host: Host) {
    this.hosts.set(host.did, host);
  }
  async deleteHost(did: string) {
    this.hosts.delete(did);
  }
  async putPushSubscription(playerDid: string, subscription: PushSubscription) {
    this.devices.set(subscription.endpoint, { playerDid, subscription });
  }
  async listPushSubscriptions(playerDid: string) {
    return [...this.devices.values()].filter((d) => d.playerDid === playerDid).map((d) => d.subscription);
  }
  async deletePushSubscription(playerDid: string, endpoint: string) {
    if (this.devices.get(endpoint)?.playerDid === playerDid) this.devices.delete(endpoint);
  }
  async listQuestionCopies(promptUri: string) {
    return new Map(this.questionCopies.get(promptUri));
  }
  async claimQuestionCopy(promptUri: string, playerDid: string, copy: Whisper) {
    const copies = this.questionCopies.get(promptUri) ?? new Map<string, Whisper>();
    const kept = copies.get(playerDid) ?? copy;
    this.questionCopies.set(promptUri, copies.set(playerDid, kept));
    return kept;
  }
  async getPrivateSpace(campaignId: string, playerDid: string) {
    return this.privateSpaces.get(`${campaignId}/${playerDid}`) ?? null;
  }
  async claimPrivateSpace(campaignId: string, playerDid: string, space: string) {
    const key = `${campaignId}/${playerDid}`;
    const kept = this.privateSpaces.get(key) ?? space;
    this.privateSpaces.set(key, kept);
    return kept;
  }
  async findPrivateSpace(space: string) {
    const key = [...this.privateSpaces].find(([, kept]) => kept === space)?.[0];
    const at = key?.indexOf("/") ?? -1;
    return key ? { campaignId: key.slice(0, at), did: key.slice(at + 1) } : null;
  }
  async listPrivateSpaces(campaignId: string) {
    return [...this.privateSpaces].filter(([key]) => key.startsWith(`${campaignId}/`)).map(([key, space]) => ({ did: key.slice(campaignId.length + 1), space }));
  }
  async claimSpaceKey(whose: SpaceOwner, key: string) {
    const has = [...this.spaceKeys].find(([, o]) => o.did === whose.did && o.campaignId === whose.campaignId)?.[0];
    if (!has) this.spaceKeys.set(key, whose);
    return has ?? key;
  }
  async findSpaceKey(key: string) {
    return this.spaceKeys.get(key) ?? null;
  }
  async listSpaceKeys(campaignId: string) {
    return [...this.spaceKeys].flatMap(([key, whose]) => (whose.campaignId === campaignId ? [{ did: whose.did, key }] : []));
  }
  async deleteSpaceKey(key: string) {
    this.spaceKeys.delete(key);
  }
  async listWhispers(campaignId: string) {
    return [...this.whispers].filter(([key]) => key.startsWith(`${campaignId}/`)).map(([key, whisper]) => ({ whose: key.slice(campaignId.length + 1), whisper }));
  }
  async getWhisper(campaignId: string, playerDid: string) {
    return this.whispers.get(`${campaignId}/${playerDid}`) ?? null;
  }
  async claimWhisper(campaignId: string, playerDid: string, whisper: Whisper) {
    const key = `${campaignId}/${playerDid}`;
    const kept = this.whispers.get(key) ?? whisper;
    this.whispers.set(key, kept);
    return kept;
  }

  async listKeptAnswers(campaignId: string, promptUri?: string) {
    return this.keptAnswers.filter((k) => k.campaignId === campaignId && k.promptUri === promptUri).map((k) => k.answer);
  }
  async listKeptBy(campaignId: string, playerDid: string) {
    return this.keptAnswers.filter((k) => k.campaignId === campaignId && k.answer.player === playerDid).map((k) => k.answer);
  }
  async listTalk(campaignId: string) {
    return this.talk.filter((t) => t.campaignId === campaignId).map((t) => t.note);
  }
  async putTalk(campaignId: string, note: TalkNote) {
    const had = this.talk.find((t) => t.note.uri === note.uri);
    if (had) had.note = note;
    else this.talk.push({ campaignId, note });
  }
  async deleteTalk(uri: string) {
    this.talk = this.talk.filter((t) => t.note.uri !== uri);
  }
  async listToForget(limit: number) {
    return [...this.toForget.values()].sort((a, b) => a.addedAt.localeCompare(b.addedAt)).slice(0, limit).map((f) => f.recording);
  }
  async putToForget(recording: ToForget, addedAt: string) {
    this.toForget.set(recording.uri, { recording, addedAt });
  }
  async deleteToForget(uri: string) {
    this.toForget.delete(uri);
  }
  async listAccessChanges(limit: number) {
    return [...this.accessChanges].sort(([, a], [, b]) => a.localeCompare(b)).slice(0, limit).map(([campaignId]) => campaignId);
  }
  async putAccessChange(campaignId: string, at: string) {
    this.accessChanges.set(campaignId, at);
  }
  async deleteAccessChange(campaignId: string) {
    this.accessChanges.delete(campaignId);
  }
  async findKeptAnswer(uri: string) {
    const kept = this.keptAnswers.find((k) => k.answer.uri === uri);
    return kept ? { campaignId: kept.campaignId, ...(kept.promptUri ? { promptUri: kept.promptUri } : {}) } : null;
  }
  async putKeptAnswer(campaignId: string, promptUri: string | undefined, answer: KeptAnswer) {
    this.keptAnswers.push({ campaignId, promptUri, answer });
  }
  async deleteKeptAnswer(uri: string) {
    this.keptAnswers = this.keptAnswers.filter((k) => k.answer.uri !== uri);
  }
}

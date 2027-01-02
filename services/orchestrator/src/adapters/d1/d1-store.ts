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
import type { Chat, ChatMember, ChatWithCampaigns, DeletedCampaign, Invite, SheetVersion, SpaceOwner, Store, StoredCreation } from "../../ports/store.js";
import { parseJson, type D1Database } from "./d1.js";

type DataRow = { data: string };

const NOT_DELETED = "NOT EXISTS (SELECT 1 FROM deleted_campaigns d WHERE d.campaign_id = campaigns.id)";

/** Every table with a `campaign_id`: what `forgetCampaign` deletes from. A test fails if one is missing. */
const OF_A_CAMPAIGN = [
  "campaign_actions",
  "campaign_seats",
  "chapters",
  "prompts",
  "places",
  "heard_chapters",
  "whispers",
  "private_spaces",
  "space_keys",
  "kept_answers",
  "table_talk",
  "access_changes",
  "chat_campaigns",
  "deleted_campaigns",
];

/** The chat of campaign 1, if that's all there is in it: no other campaign, and nobody. */
const EMPTY_WITHOUT =
  "SELECT chat_id FROM chat_campaigns GROUP BY chat_id HAVING COUNT(*) = 1 AND MIN(campaign_id) = ?1 AND NOT EXISTS (SELECT 1 FROM chat_members m WHERE m.chat_id = chat_campaigns.chat_id)";

/** The chats person 1 is in. */
const THEIR_CHATS = "SELECT chat_id FROM chat_members WHERE did = ?1";

/**
 * Cloudflare D1 (SQLite) implementation of the Store port. Mirrors
 * `PostgresStore` query for query; JSON documents live in TEXT columns.
 */
export class D1Store implements Store {
  constructor(private readonly db: D1Database) {}

  private async one<T>(sql: string, ...params: unknown[]): Promise<T | null> {
    const row = await this.db.prepare(sql).bind(...params).first<DataRow>();
    return parseJson<T>(row?.data);
  }

  private async many<T>(sql: string, ...params: unknown[]): Promise<T[]> {
    const { results } = await this.db.prepare(sql).bind(...params).all<DataRow>();
    return results.flatMap((r) => {
      const value = parseJson<T>(r.data);
      return value === null ? [] : [value];
    });
  }

  private async exec(sql: string, ...params: unknown[]): Promise<void> {
    await this.db.prepare(sql).bind(...params).run();
  }

  async getCampaign(id: string): Promise<Campaign | null> {
    return this.one<Campaign>(`SELECT data FROM campaigns WHERE id = ?1 AND ${NOT_DELETED}`, id);
  }

  async putCampaign(id: string, campaign: Campaign): Promise<void> {
    await this.exec(
      `INSERT INTO campaigns (id, dm_did, title, data, created_at) VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT (id) DO UPDATE SET dm_did = ?2, title = ?3, data = ?4`,
      id,
      campaign.dm,
      campaign.title,
      JSON.stringify(campaign),
      campaign.createdAt,
    );
  }

  async listCampaigns(filter?: { did?: string }): Promise<Array<{ id: string; campaign: Campaign }>> {
    // Postgres uses `data->'party' @> [...]`; json_each is the SQLite spelling.
    const stmt = filter?.did
      ? this.db
          .prepare(
            `SELECT id, data FROM campaigns
             WHERE (dm_did = ?1
                OR EXISTS (SELECT 1 FROM json_each(campaigns.data, '$.party') WHERE json_each.value = ?2))
               AND ${NOT_DELETED}
             ORDER BY created_at DESC`,
          )
          .bind(filter.did, `at://${filter.did}`)
      : this.db.prepare(`SELECT id, data FROM campaigns WHERE ${NOT_DELETED} ORDER BY created_at DESC`);
    const { results } = await stmt.all<{ id: string; data: string }>();
    return results.flatMap((r) => {
      const campaign = parseJson<Campaign>(r.data);
      return campaign ? [{ id: r.id, campaign }] : [];
    });
  }

  async markCampaignDeleted(id: string, deletedAt: string): Promise<void> {
    await this.exec("INSERT INTO deleted_campaigns (campaign_id, deleted_at) VALUES (?1, ?2) ON CONFLICT (campaign_id) DO NOTHING", id, deletedAt);
  }

  async markQuestionsGone(id: string): Promise<void> {
    await this.exec("UPDATE deleted_campaigns SET questions_gone = 1 WHERE campaign_id = ?1", id);
  }

  async unmarkCampaignDeleted(id: string): Promise<void> {
    await this.exec("DELETE FROM deleted_campaigns WHERE campaign_id = ?1", id);
  }

  async getDeletedCampaign(id: string): Promise<DeletedCampaign | null> {
    return (await this.deleted("c.id = ?1", id))[0] ?? null;
  }

  async listDeletedCampaigns(did: string): Promise<DeletedCampaign[]> {
    return this.deleted("(c.dm_did = ?1 OR EXISTS (SELECT 1 FROM json_each(c.data, '$.party') WHERE json_each.value = 'at://' || ?1))", did);
  }

  async listDeletedBefore(before: string): Promise<DeletedCampaign[]> {
    return this.deleted("d.deleted_at < ?1", before);
  }

  async forgetCampaign(id: string): Promise<void> {
    // In order: copies are found by their question, and an invite points at its campaign. A batch is all or nothing.
    await this.db.batch(
      [
        "DELETE FROM question_copies WHERE prompt_uri IN (SELECT json_extract(data, '$.antiphonyPromptUri') FROM prompts WHERE campaign_id = ?1)",
        `DELETE FROM chat_invites WHERE chat_id IN (${EMPTY_WITHOUT})`,
        `DELETE FROM whispers WHERE campaign_id IN (${EMPTY_WITHOUT})`,
        `DELETE FROM chats WHERE id IN (${EMPTY_WITHOUT})`,
        ...OF_A_CAMPAIGN.map((table) => `DELETE FROM ${table} WHERE campaign_id = ?1`),
        "DELETE FROM campaigns WHERE id = ?1",
      ].map((sql) => this.db.prepare(sql).bind(id)),
    );
  }

  private async deleted(where: string, value: string): Promise<DeletedCampaign[]> {
    const { results } = await this.db
      .prepare(`SELECT c.id, c.data, d.deleted_at AS deletedAt, d.questions_gone AS questionsGone FROM campaigns c JOIN deleted_campaigns d ON d.campaign_id = c.id WHERE ${where} ORDER BY d.deleted_at DESC`)
      .bind(value)
      .all<{ id: string; data: string; deletedAt: string; questionsGone: number }>();
    return results.flatMap(({ id, data, deletedAt, questionsGone }) => {
      const campaign = parseJson<Campaign>(data);
      return campaign ? [{ id, campaign, deletedAt, questionsGone: questionsGone === 1 }] : [];
    });
  }

  async startChat({ id, name, startedBy, createdAt, members }: Chat, campaignId: string): Promise<void> {
    // The campaign goes in last: until then it has no chat, so the others can tell they're first. A batch is all or nothing.
    const first = "NOT EXISTS (SELECT 1 FROM chat_campaigns WHERE campaign_id = ?1)";
    await this.db.batch([
      this.db.prepare(`INSERT OR IGNORE INTO chats (id, name, started_by, created_at) SELECT ?2, ?3, ?4, ?5 WHERE ${first}`).bind(campaignId, id, name, startedBy, createdAt),
      ...members.map((m) =>
        this.db
          .prepare(`INSERT OR IGNORE INTO chat_members (chat_id, did, admin, character_id, joined_at) SELECT ?2, ?3, ?4, ?5, ?6 WHERE ${first}`)
          .bind(campaignId, id, m.did, m.admin ? 1 : 0, m.character ?? null, m.joinedAt),
      ),
      this.db.prepare("INSERT OR IGNORE INTO chat_campaigns (campaign_id, chat_id) VALUES (?1, ?2)").bind(campaignId, id),
    ]);
  }

  async getChatOf(campaignId: string): Promise<string | null> {
    const row = await this.db.prepare("SELECT chat_id AS chatId FROM chat_campaigns WHERE campaign_id = ?1").bind(campaignId).first<{ chatId: string }>();
    return row?.chatId ?? null;
  }

  async getChat(id: string): Promise<ChatWithCampaigns | null> {
    return (await this.chats("?1", id))[0] ?? null;
  }

  async listChats(did: string): Promise<ChatWithCampaigns[]> {
    return this.chats(THEIR_CHATS, did);
  }

  private async chats(which: string, value: string): Promise<ChatWithCampaigns[]> {
    const all = async <T>(sql: string) => (await this.db.prepare(sql).bind(value).all<T>()).results;
    const [chats, members, campaigns] = await Promise.all([
      all<{ id: string; name: string; startedBy: string; createdAt: string }>(`SELECT id, name, started_by AS startedBy, created_at AS createdAt FROM chats WHERE id IN (${which}) ORDER BY created_at DESC, id`),
      all<{ chatId: string; did: string; admin: number; character: string | null; joinedAt: string; there: number | null; lineUri: string | null; saidAt: string | null }>(
        `SELECT chat_id AS chatId, did, admin, character_id AS character, joined_at AS joinedAt, there, uri AS lineUri, said_at AS saidAt FROM chat_members LEFT JOIN chat_fire USING (chat_id, did) LEFT JOIN chat_fire_lines USING (chat_id, did) WHERE chat_id IN (${which}) ORDER BY admin DESC, joined_at, did`,
      ),
      all<{ chatId: string; id: string }>(`SELECT chat_id AS chatId, campaign_id AS id FROM chat_campaigns WHERE chat_id IN (${which}) ORDER BY campaign_id`),
    ]);
    return chats.map((chat) => ({
      ...chat,
      members: members.filter((m) => m.chatId === chat.id).map((m) => ({ did: m.did, admin: m.admin === 1, joinedAt: m.joinedAt, ...(m.character ? { character: m.character } : {}), ...(m.there === null ? {} : { atFire: m.there === 1 }), ...(m.lineUri && m.saidAt ? { fireLine: { uri: m.lineUri, at: m.saidAt } } : {}) })),
      campaigns: campaigns.filter((c) => c.chatId === chat.id).map((c) => c.id),
    }));
  }

  async addChatMember(chatId: string, { did, admin, character, joinedAt }: ChatMember): Promise<void> {
    await this.exec(
      `INSERT INTO chat_members (chat_id, did, admin, character_id, joined_at) VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT (chat_id, did) DO UPDATE SET character_id = COALESCE(character_id, ?4)`,
      chatId,
      did,
      admin ? 1 : 0,
      character ?? null,
      joinedAt,
    );
  }

  async deleteChatMember(chatId: string, did: string): Promise<void> {
    await this.db.batch(["chat_fire", "chat_fire_lines", "chat_members"].map((table) => this.db.prepare(`DELETE FROM ${table} WHERE chat_id = ?1 AND did = ?2`).bind(chatId, did)));
  }

  async setChatAdmin(chatId: string, did: string, admin: boolean): Promise<void> {
    await this.exec("UPDATE chat_members SET admin = ?3 WHERE chat_id = ?1 AND did = ?2", chatId, did, admin ? 1 : 0);
  }

  async setAtFire(chatId: string, did: string, atFire: boolean): Promise<void> {
    // Only somebody who's in it: they may have just left.
    await this.exec(
      `INSERT INTO chat_fire (chat_id, did, there) SELECT chat_id, did, ?3 FROM chat_members WHERE chat_id = ?1 AND did = ?2
       ON CONFLICT (chat_id, did) DO UPDATE SET there = ?3`,
      chatId,
      did,
      atFire ? 1 : 0,
    );
  }

  async setFireLine(chatId: string, did: string, line: { uri: string; at: string } | null): Promise<void> {
    if (!line) return this.exec("DELETE FROM chat_fire_lines WHERE chat_id = ?1 AND did = ?2", chatId, did);
    await this.exec(
      `INSERT INTO chat_fire_lines (chat_id, did, uri, said_at) SELECT chat_id, did, ?3, ?4 FROM chat_members WHERE chat_id = ?1 AND did = ?2
       ON CONFLICT (chat_id, did) DO UPDATE SET uri = ?3, said_at = ?4`,
      chatId,
      did,
      line.uri,
      line.at,
    );
  }

  async renameChat(chatId: string, name: string): Promise<void> {
    await this.exec("UPDATE chats SET name = ?2 WHERE id = ?1", chatId, name);
  }

  async deleteChat(chatId: string): Promise<void> {
    await this.db.batch(
      ["DELETE FROM chat_invites WHERE chat_id = ?1", "DELETE FROM chat_fire WHERE chat_id = ?1", "DELETE FROM chat_fire_lines WHERE chat_id = ?1", "DELETE FROM whispers WHERE campaign_id = ?1", "DELETE FROM chat_members WHERE chat_id = ?1", "DELETE FROM chats WHERE id = ?1"].map((sql) => this.db.prepare(sql).bind(chatId)),
    );
  }

  async listCampaignsWithoutChat(limit: number): Promise<Array<{ id: string; campaign: Campaign }>> {
    const { results } = await this.db
      .prepare("SELECT id, data FROM campaigns WHERE NOT EXISTS (SELECT 1 FROM chat_campaigns c WHERE c.campaign_id = campaigns.id) ORDER BY created_at LIMIT ?1")
      .bind(limit)
      .all<{ id: string; data: string }>();
    return results.flatMap((r) => {
      const campaign = parseJson<Campaign>(r.data);
      return campaign ? [{ id: r.id, campaign }] : [];
    });
  }

  async createInvite({ code, chatId, createdBy, createdAt }: Invite): Promise<void> {
    await this.exec("INSERT INTO chat_invites (code, chat_id, created_by, created_at) VALUES (?1, ?2, ?3, ?4)", code, chatId, createdBy, createdAt);
  }

  async getInvite(code: string): Promise<Invite | null> {
    return this.db.prepare("SELECT code, chat_id AS chatId, created_by AS createdBy, created_at AS createdAt FROM chat_invites WHERE code = ?1").bind(code).first<Invite>();
  }

  async deleteInvites(chatId: string): Promise<void> {
    await this.exec("DELETE FROM chat_invites WHERE chat_id = ?1", chatId);
  }

  async getCharacter(id: string): Promise<CharacterProfile | null> {
    return this.one<CharacterProfile>("SELECT data FROM characters WHERE id = ?1", id);
  }

  async putCharacter(id: string, profile: CharacterProfile): Promise<void> {
    await this.exec(
      `INSERT INTO characters (id, player_did, display_name, data, created_at) VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT (id) DO UPDATE SET player_did = ?2, display_name = ?3, data = ?4`,
      id,
      profile.player ?? null,
      profile.displayName,
      JSON.stringify(profile),
      profile.createdAt,
    );
  }

  async putSheetVersion(characterId: string, ref: StrongRef, sheet: CharacterSheet): Promise<void> {
    // Plain INSERT, no upsert: a second write to the same URI fails. Versions are immutable.
    await this.exec(
      "INSERT INTO sheet_versions (uri, character_id, data, created_at) VALUES (?1, ?2, ?3, ?4)",
      ref.uri,
      characterId,
      JSON.stringify({ ref, sheet }),
      sheet.createdAt,
    );
  }

  async getSheetVersion(uri: string): Promise<SheetVersion | null> {
    return this.one<SheetVersion>("SELECT data FROM sheet_versions WHERE uri = ?1", uri);
  }

  async listSheetVersions(characterId: string): Promise<SheetVersion[]> {
    return this.many<SheetVersion>(
      "SELECT data FROM sheet_versions WHERE character_id = ?1 ORDER BY created_at ASC, uri ASC",
      characterId,
    );
  }

  async getSeat(campaignId: string, characterId: string): Promise<CampaignSeat | null> {
    return this.one<CampaignSeat>(
      "SELECT data FROM campaign_seats WHERE campaign_id = ?1 AND character_id = ?2",
      campaignId,
      characterId,
    );
  }

  async putSeat(campaignId: string, characterId: string, seat: CampaignSeat): Promise<void> {
    await this.exec(
      `INSERT INTO campaign_seats (campaign_id, character_id, data, created_at) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (campaign_id, character_id) DO UPDATE SET data = ?3`,
      campaignId,
      characterId,
      JSON.stringify(seat),
      seat.createdAt,
    );
  }

  async listSeats(campaignId: string): Promise<Array<{ characterId: string; seat: CampaignSeat }>> {
    const rows = await this.db
      .prepare("SELECT character_id, data FROM campaign_seats WHERE campaign_id = ?1 ORDER BY character_id")
      .bind(campaignId)
      .all<{ character_id: string; data: string }>();
    return rows.results.flatMap((r) => {
      const seat = parseJson<CampaignSeat>(r.data);
      return seat ? [{ characterId: r.character_id, seat }] : [];
    });
  }

  async putAction(campaignId: string, uri: string, action: CampaignAction): Promise<void> {
    // Plain INSERT, no upsert: the log is append-only.
    await this.exec(
      "INSERT INTO campaign_actions (uri, campaign_id, data, created_at) VALUES (?1, ?2, ?3, ?4)",
      uri,
      campaignId,
      JSON.stringify({ uri, action }),
      action.createdAt,
    );
  }

  async listActions(campaignId: string): Promise<Array<{ uri: string; action: CampaignAction }>> {
    return this.many<{ uri: string; action: CampaignAction }>(
      "SELECT data FROM campaign_actions WHERE campaign_id = ?1 ORDER BY created_at ASC, uri ASC",
      campaignId,
    );
  }

  async getBehavior(characterId: string): Promise<BehaviorModel | null> {
    return this.one<BehaviorModel>("SELECT data FROM character_behaviors WHERE character_id = ?1", characterId);
  }

  async putBehavior(characterId: string, behavior: BehaviorModel): Promise<void> {
    await this.exec(
      `INSERT INTO character_behaviors (character_id, data, updated_at) VALUES (?1, ?2, ?3)
       ON CONFLICT (character_id) DO UPDATE SET data = ?2, updated_at = ?3`,
      characterId,
      JSON.stringify(behavior),
      behavior.updatedAt,
    );
  }

  async getVoice(characterId: string): Promise<VoiceProfile | null> {
    return this.one<VoiceProfile>("SELECT data FROM voice_profiles WHERE character_id = ?1", characterId);
  }

  async putVoice(characterId: string, voice: VoiceProfile): Promise<void> {
    await this.exec(
      `INSERT INTO voice_profiles (character_id, data, created_at) VALUES (?1, ?2, ?3)
       ON CONFLICT (character_id) DO UPDATE SET data = ?2`,
      characterId,
      JSON.stringify(voice),
      voice.createdAt,
    );
  }

  async getCreation(id: string): Promise<Creation | null> {
    return this.one<Creation>("SELECT data FROM creations WHERE id = ?1", id);
  }

  async putCreation(id: string, creation: Creation): Promise<void> {
    await this.exec(
      `INSERT INTO creations (id, player_did, data, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT (id) DO UPDATE SET data = ?3, updated_at = ?5`,
      id,
      creation.player,
      JSON.stringify(creation),
      creation.createdAt,
      creation.updatedAt,
    );
  }

  async deleteCreation(id: string): Promise<void> {
    await this.exec("DELETE FROM creations WHERE id = ?1", id);
  }

  async listCreations(playerDid: string): Promise<StoredCreation[]> {
    const { results } = await this.db
      .prepare("SELECT id, data FROM creations WHERE player_did = ?1 ORDER BY created_at DESC, id DESC")
      .bind(playerDid)
      .all<{ id: string; data: string }>();
    return results.flatMap((r) => {
      const creation = parseJson<Creation>(r.data);
      return creation ? [{ id: r.id, creation }] : [];
    });
  }

  async listChapters(campaignId: string): Promise<Chapter[]> {
    return this.many<Chapter>(
      "SELECT data FROM chapters WHERE campaign_id = ?1 ORDER BY chapter_index ASC",
      campaignId,
    );
  }

  async putChapter(id: string, chapter: Chapter): Promise<void> {
    await this.exec(
      `INSERT INTO chapters (id, campaign_id, chapter_index, data, created_at) VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT (id) DO UPDATE SET campaign_id = ?2, chapter_index = ?3, data = ?4`,
      id,
      chapter.campaign.replace(/^at:\/\//, ""),
      chapter.index,
      JSON.stringify(chapter),
      chapter.createdAt,
    );
  }

  async listPrompts(campaignId: string): Promise<Prompt[]> {
    return this.many<Prompt>("SELECT data FROM prompts WHERE campaign_id = ?1 ORDER BY created_at ASC", campaignId);
  }

  async putPrompt(id: string, prompt: Prompt): Promise<void> {
    const campaignId = prompt.campaign.replace(/^at:\/\//, "");
    const existing = await this.db
      .prepare("SELECT campaign_id FROM prompts WHERE id = ?1")
      .bind(id)
      .first<{ campaign_id: string }>();
    if (existing && existing.campaign_id !== campaignId) {
      throw new Error(`Prompt ${id} belongs to another campaign`);
    }
    await this.exec(
      `INSERT INTO prompts (id, campaign_id, data, created_at) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (id) DO UPDATE SET data = ?3 WHERE prompts.campaign_id = ?2`,
      id,
      campaignId,
      JSON.stringify(prompt),
      prompt.createdAt,
    );
  }

  async getPrompt(id: string): Promise<Prompt | null> {
    return this.one<Prompt>("SELECT data FROM prompts WHERE id = ?1", id);
  }

  async listPlaces(campaignId: string): Promise<Place[]> {
    return this.many<Place>("SELECT data FROM places WHERE campaign_id = ?1 ORDER BY place_index ASC", campaignId);
  }

  async putPlace(campaignId: string, place: Place): Promise<void> {
    await this.exec(
      `INSERT INTO places (campaign_id, place_index, data, created_at) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (campaign_id, place_index) DO UPDATE SET data = ?3`,
      campaignId,
      place.index,
      JSON.stringify(place),
      place.createdAt,
    );
  }

  async getHeard(campaignId: string, playerDid: string): Promise<number> {
    const row = await this.db
      .prepare("SELECT chapter_index FROM heard_chapters WHERE campaign_id = ?1 AND player_did = ?2")
      .bind(campaignId, playerDid)
      .first<{ chapter_index: number }>();
    return row?.chapter_index ?? 0;
  }

  async putHeard(campaignId: string, playerDid: string, chapterIndex: number): Promise<void> {
    await this.exec(
      `INSERT INTO heard_chapters (campaign_id, player_did, chapter_index) VALUES (?1, ?2, ?3)
       ON CONFLICT (campaign_id, player_did) DO UPDATE SET chapter_index = MAX(chapter_index, ?3)`,
      campaignId,
      playerDid,
      chapterIndex,
    );
  }

  async getHandles(dids: string[]): Promise<Map<string, string>> {
    // One parameter however many there are: D1 allows 100.
    const { results } = await this.db
      .prepare("SELECT did, handle FROM handles WHERE did IN (SELECT value FROM json_each(?1))")
      .bind(JSON.stringify(dids))
      .all<{ did: string; handle: string }>();
    return new Map(results.map((r) => [r.did, r.handle]));
  }

  async keepHandle(did: string, handle: string, signedInAt: string): Promise<string> {
    await this.exec(
      `INSERT INTO handles (did, handle, signed_in_at) VALUES (?1, ?2, ?3)
       ON CONFLICT (did) DO UPDATE SET handle = ?2, signed_in_at = ?3 WHERE handles.signed_in_at <= ?3`,
      did,
      handle,
      signedInAt,
    );
    return (await this.getHandles([did])).get(did) ?? handle;
  }

  async getSealImprint(playerDid: string): Promise<SealImprint | null> {
    return this.one<SealImprint>("SELECT data FROM seal_imprints WHERE player_did = ?1", playerDid);
  }

  async getLessons(playerDid: string): Promise<string[]> {
    const { results } = await this.db.prepare("SELECT lesson FROM lessons WHERE player_did = ?1").bind(playerDid).all<{ lesson: string }>();
    return results.map((r) => r.lesson);
  }

  async learnLesson(playerDid: string, lesson: string): Promise<void> {
    await this.exec("INSERT INTO lessons (player_did, lesson) VALUES (?1, ?2) ON CONFLICT DO NOTHING", playerDid, lesson);
  }

  async putSealImprint(playerDid: string, imprint: SealImprint): Promise<void> {
    await this.exec(
      `INSERT INTO seal_imprints (player_did, data) VALUES (?1, ?2)
       ON CONFLICT (player_did) DO UPDATE SET data = ?2`,
      playerDid,
      JSON.stringify(imprint),
    );
  }

  async listWorkingChapters(): Promise<Array<{ id: string; chapter: Chapter }>> {
    const { results } = await this.db
      .prepare("SELECT id, data FROM chapters WHERE json_extract(data, '$.status') IN ('writing', 'rendering')")
      .bind()
      .all<{ id: string; data: string }>();
    return results.flatMap(({ id, data }) => {
      const chapter = parseJson<Chapter>(data);
      return chapter ? [{ id, chapter }] : [];
    });
  }

  async getPublication(characterId: string): Promise<Publication | null> {
    return this.one<Publication>("SELECT data FROM publications WHERE character_id = ?1", characterId);
  }

  async putPublication(characterId: string, publication: Publication): Promise<void> {
    await this.exec(
      `INSERT INTO publications (character_id, state, retry_at, data) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (character_id) DO UPDATE SET state = ?2, retry_at = ?3, data = ?4`,
      characterId,
      publication.state,
      publication.retryAt,
      JSON.stringify(publication),
    );
  }

  async listDuePublications(now: string, limit: number): Promise<string[]> {
    const { results } = await this.db
      .prepare("SELECT character_id AS id FROM publications WHERE state != 'done' AND retry_at <= ?1 ORDER BY retry_at LIMIT ?2")
      .bind(now, limit)
      .all<{ id: string }>();
    return results.map((r) => r.id);
  }

  async listFailures(): Promise<Failure[]> {
    return this.many<Failure>("SELECT data FROM failures ORDER BY json_extract(data, '$.lastAt') DESC");
  }

  async putFailure(failure: Failure): Promise<void> {
    await this.exec(
      "INSERT INTO failures (kind, data) VALUES (?1, ?2) ON CONFLICT (kind) DO UPDATE SET data = excluded.data",
      failure.kind,
      JSON.stringify(failure),
    );
  }

  async deleteFailure(kind: FailureKind): Promise<void> {
    await this.exec("DELETE FROM failures WHERE kind = ?1", kind);
  }

  async listHosts(): Promise<Host[]> {
    return this.many<Host>("SELECT data FROM hosts ORDER BY json_extract(data, '$.addedAt')");
  }

  async isHost(did: string): Promise<boolean> {
    return (await this.db.prepare("SELECT 1 FROM hosts WHERE did = ?1").bind(did).first()) !== null;
  }

  async putHost(host: Host): Promise<void> {
    await this.exec("INSERT INTO hosts (did, data) VALUES (?1, ?2) ON CONFLICT (did) DO UPDATE SET data = excluded.data", host.did, JSON.stringify(host));
  }

  async deleteHost(did: string): Promise<void> {
    await this.exec("DELETE FROM hosts WHERE did = ?1", did);
  }

  async putPushSubscription(playerDid: string, subscription: PushSubscription): Promise<void> {
    await this.exec(
      `INSERT INTO push_subscriptions (endpoint, player_did, data) VALUES (?1, ?2, ?3)
       ON CONFLICT (endpoint) DO UPDATE SET player_did = ?2, data = ?3`,
      subscription.endpoint,
      playerDid,
      JSON.stringify(subscription),
    );
  }

  async listPushSubscriptions(playerDid: string): Promise<PushSubscription[]> {
    return this.many<PushSubscription>("SELECT data FROM push_subscriptions WHERE player_did = ?1 LIMIT 20", playerDid);
  }

  async deletePushSubscription(playerDid: string, endpoint: string): Promise<void> {
    await this.exec("DELETE FROM push_subscriptions WHERE endpoint = ?1 AND player_did = ?2", endpoint, playerDid);
  }

  async listQuestionCopies(promptUri: string): Promise<Map<string, Whisper>> {
    const { results } = await this.db
      .prepare("SELECT player_did AS did, data FROM question_copies WHERE prompt_uri = ?1")
      .bind(promptUri)
      .all<{ did: string; data: string }>();
    return new Map(
      results.flatMap(({ did, data }) => {
        const copy = parseJson<Whisper>(data);
        return copy ? [[did, copy] as const] : [];
      }),
    );
  }

  async claimQuestionCopy(promptUri: string, playerDid: string, copy: Whisper): Promise<Whisper> {
    await this.exec(
      "INSERT INTO question_copies (prompt_uri, player_did, data) VALUES (?1, ?2, ?3) ON CONFLICT (prompt_uri, player_did) DO NOTHING",
      promptUri,
      playerDid,
      JSON.stringify(copy),
    );
    return (await this.listQuestionCopies(promptUri)).get(playerDid) ?? copy;
  }

  async getPrivateSpace(campaignId: string, playerDid: string): Promise<string | null> {
    return this.one<string>("SELECT data FROM private_spaces WHERE campaign_id = ?1 AND player_did = ?2", campaignId, playerDid);
  }

  async claimPrivateSpace(campaignId: string, playerDid: string, space: string): Promise<string> {
    await this.exec(
      "INSERT INTO private_spaces (campaign_id, player_did, data) VALUES (?1, ?2, ?3) ON CONFLICT (campaign_id, player_did) DO NOTHING",
      campaignId,
      playerDid,
      JSON.stringify(space),
    );
    return (await this.getPrivateSpace(campaignId, playerDid)) ?? space;
  }

  async findPrivateSpace(space: string): Promise<{ campaignId: string; did: string } | null> {
    return this.one<{ campaignId: string; did: string }>("SELECT json_object('campaignId', campaign_id, 'did', player_did) AS data FROM private_spaces WHERE data = ?1", JSON.stringify(space));
  }

  async listPrivateSpaces(campaignId: string): Promise<Array<{ did: string; space: string }>> {
    return this.many<{ did: string; space: string }>("SELECT json_object('did', player_did, 'space', json(data)) AS data FROM private_spaces WHERE campaign_id = ?1 ORDER BY player_did", campaignId);
  }

  async claimSpaceKey({ did, campaignId = "" }: SpaceOwner, key: string): Promise<string> {
    await this.exec("INSERT INTO space_keys (campaign_id, player_did, data) VALUES (?1, ?2, ?3) ON CONFLICT (campaign_id, player_did) DO NOTHING", campaignId, did, JSON.stringify(key));
    return (await this.one<string>("SELECT data FROM space_keys WHERE campaign_id = ?1 AND player_did = ?2", campaignId, did)) ?? key;
  }

  async findSpaceKey(key: string): Promise<SpaceOwner | null> {
    const whose = await this.one<{ did: string; campaignId: string }>("SELECT json_object('did', player_did, 'campaignId', campaign_id) AS data FROM space_keys WHERE data = ?1", JSON.stringify(key));
    return whose && { did: whose.did, ...(whose.campaignId ? { campaignId: whose.campaignId } : {}) };
  }

  async listSpaceKeys(campaignId: string): Promise<Array<{ did: string; key: string }>> {
    return this.many<{ did: string; key: string }>("SELECT json_object('did', player_did, 'key', json_extract(data, '$')) AS data FROM space_keys WHERE campaign_id = ?1", campaignId);
  }

  async deleteSpaceKey(key: string): Promise<void> {
    await this.exec("DELETE FROM space_keys WHERE data = ?1", JSON.stringify(key));
  }

  async listWhispers(campaignId: string): Promise<Array<{ whose: string; whisper: Whisper }>> {
    return this.many<{ whose: string; whisper: Whisper }>("SELECT json_object('whose', player_did, 'whisper', json(data)) AS data FROM whispers WHERE campaign_id = ?1", campaignId);
  }

  async getWhisper(campaignId: string, playerDid: string): Promise<Whisper | null> {
    return this.one<Whisper>("SELECT data FROM whispers WHERE campaign_id = ?1 AND player_did = ?2", campaignId, playerDid);
  }

  async claimWhisper(campaignId: string, playerDid: string, whisper: Whisper): Promise<Whisper> {
    await this.exec(
      `INSERT INTO whispers (campaign_id, player_did, data, created_at) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (campaign_id, player_did) DO NOTHING`,
      campaignId,
      playerDid,
      JSON.stringify(whisper),
      whisper.createdAt,
    );
    return (await this.getWhisper(campaignId, playerDid)) ?? whisper;
  }

  async listKeptAnswers(campaignId: string, promptUri = ""): Promise<KeptAnswer[]> {
    return this.many<KeptAnswer>("SELECT data FROM kept_answers WHERE campaign_id = ?1 AND prompt_uri = ?2 ORDER BY created_at, uri", campaignId, promptUri);
  }

  async listKeptBy(campaignId: string, playerDid: string): Promise<KeptAnswer[]> {
    return this.many<KeptAnswer>("SELECT data FROM kept_answers WHERE campaign_id = ?1 AND json_extract(data, '$.player') = ?2 ORDER BY created_at, uri", campaignId, playerDid);
  }

  async listTalk(campaignId: string): Promise<TalkNote[]> {
    return this.many<TalkNote>("SELECT data FROM table_talk WHERE campaign_id = ?1 ORDER BY created_at, uri", campaignId);
  }

  async putTalk(campaignId: string, note: TalkNote): Promise<void> {
    await this.exec("INSERT INTO table_talk (uri, campaign_id, data, created_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (uri) DO UPDATE SET data = excluded.data", note.uri, campaignId, JSON.stringify(note), note.createdAt);
  }

  async deleteTalk(uri: string): Promise<void> {
    await this.exec("DELETE FROM table_talk WHERE uri = ?1", uri);
  }

  async listToForget(limit: number): Promise<ToForget[]> {
    return this.many<ToForget>("SELECT data FROM to_forget ORDER BY added_at, uri LIMIT ?1", limit);
  }

  async putToForget(recording: ToForget, addedAt: string): Promise<void> {
    await this.exec("INSERT INTO to_forget (uri, data, added_at) VALUES (?1, ?2, ?3) ON CONFLICT (uri) DO UPDATE SET data = excluded.data, added_at = excluded.added_at", recording.uri, JSON.stringify(recording), addedAt);
  }

  async deleteToForget(uri: string): Promise<void> {
    await this.exec("DELETE FROM to_forget WHERE uri = ?1", uri);
  }

  async listAccessChanges(limit: number): Promise<string[]> {
    return this.many<string>("SELECT json_quote(campaign_id) AS data FROM access_changes ORDER BY added_at, campaign_id LIMIT ?1", limit);
  }

  async putAccessChange(campaignId: string, at: string): Promise<void> {
    await this.exec("INSERT INTO access_changes (campaign_id, added_at) VALUES (?1, ?2) ON CONFLICT (campaign_id) DO UPDATE SET added_at = excluded.added_at", campaignId, at);
  }

  async deleteAccessChange(campaignId: string): Promise<void> {
    await this.exec("DELETE FROM access_changes WHERE campaign_id = ?1", campaignId);
  }

  async findKeptAnswer(uri: string): Promise<{ campaignId: string; promptUri?: string } | null> {
    const kept = await this.one<{ campaignId: string; promptUri: string }>("SELECT json_object('campaignId', campaign_id, 'promptUri', prompt_uri) AS data FROM kept_answers WHERE uri = ?1", uri);
    return kept && { campaignId: kept.campaignId, ...(kept.promptUri ? { promptUri: kept.promptUri } : {}) };
  }

  async putKeptAnswer(campaignId: string, promptUri: string | undefined, answer: KeptAnswer): Promise<void> {
    await this.exec(
      "INSERT INTO kept_answers (uri, campaign_id, prompt_uri, data, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
      answer.uri,
      campaignId,
      promptUri ?? "",
      JSON.stringify(answer),
      answer.createdAt,
    );
  }

  async deleteKeptAnswer(uri: string): Promise<void> {
    await this.exec("DELETE FROM kept_answers WHERE uri = ?1", uri);
  }
}

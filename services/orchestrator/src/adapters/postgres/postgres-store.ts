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
import type { SqlClient } from "../../ports/sql-client.js";
import type { Chat, ChatMember, ChatWithCampaigns, DeletedCampaign, Invite, SheetVersion, SpaceOwner, Store, StoredCreation } from "../../ports/store.js";

const NOT_DELETED = "NOT EXISTS (SELECT 1 FROM deleted_campaigns d WHERE d.campaign_id = campaigns.id)";

/** Every table with a `campaign_id` but the invites: what `forgetCampaign` deletes from. A test fails if one is missing. */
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
  "SELECT chat_id FROM chat_campaigns GROUP BY chat_id HAVING COUNT(*) = 1 AND MIN(campaign_id) = $1 AND NOT EXISTS (SELECT 1 FROM chat_members m WHERE m.chat_id = chat_campaigns.chat_id)";

/** The chats person 1 is in. */
const THEIR_CHATS = "SELECT chat_id FROM chat_members WHERE did = $1";

/**
 * PostgreSQL implementation of the Store port.
 * Uses parameterised SQL queries against an SqlClient.
 */
export class PostgresStore implements Store {
  constructor(private readonly sql: SqlClient) {}

  async getCampaign(id: string): Promise<Campaign | null> {
    const rows = await this.sql.query<{ data: Campaign }>(
      `SELECT data FROM campaigns WHERE id = $1 AND ${NOT_DELETED}`,
      [id],
    );
    return rows[0]?.data ?? null;
  }

  async putCampaign(id: string, campaign: Campaign): Promise<void> {
    await this.sql.query(
      `INSERT INTO campaigns (id, dm_did, title, data, created_at)
       VALUES ($1, $2, $3, $4::jsonb, $5)
       ON CONFLICT (id) DO UPDATE SET dm_did = $2, title = $3, data = $4::jsonb`,
      [id, campaign.dm, campaign.title, JSON.stringify(campaign), campaign.createdAt],
    );
  }

  async listCampaigns(filter?: { did?: string }): Promise<Array<{ id: string; campaign: Campaign }>> {
    let text = `SELECT id, data FROM campaigns WHERE ${NOT_DELETED}`;
    const params: unknown[] = [];
    if (filter?.did) {
      text += " AND (dm_did = $1 OR data->'party' @> $2::jsonb)";
      params.push(filter.did, JSON.stringify([`at://${filter.did}`]));
    }
    text += " ORDER BY created_at DESC";
    const rows = await this.sql.query<{ id: string; data: Campaign }>(text, params);
    return rows.map((r) => ({ id: r.id, campaign: r.data }));
  }

  async markCampaignDeleted(id: string, deletedAt: string): Promise<void> {
    await this.sql.query("INSERT INTO deleted_campaigns (campaign_id, deleted_at) VALUES ($1, $2) ON CONFLICT (campaign_id) DO NOTHING", [id, deletedAt]);
  }

  async markQuestionsGone(id: string): Promise<void> {
    await this.sql.query("UPDATE deleted_campaigns SET questions_gone = TRUE WHERE campaign_id = $1", [id]);
  }

  async unmarkCampaignDeleted(id: string): Promise<void> {
    await this.sql.query("DELETE FROM deleted_campaigns WHERE campaign_id = $1", [id]);
  }

  async getDeletedCampaign(id: string): Promise<DeletedCampaign | null> {
    return (await this.deleted("c.id = $1", id))[0] ?? null;
  }

  async listDeletedCampaigns(did: string): Promise<DeletedCampaign[]> {
    return this.deleted("(c.dm_did = $1 OR c.data->'party' @> $2::jsonb)", did, JSON.stringify([`at://${did}`]));
  }

  async listDeletedBefore(before: string): Promise<DeletedCampaign[]> {
    return this.deleted("d.deleted_at < $1", before);
  }

  async forgetCampaign(id: string): Promise<void> {
    // One statement, so it's all or nothing. Invites go with their campaign (ON DELETE CASCADE).
    const each = OF_A_CAMPAIGN.map((table) => `${table}_gone AS (DELETE FROM ${table} WHERE campaign_id = $1)`);
    await this.sql.query(
      `WITH copies_gone AS (DELETE FROM question_copies WHERE prompt_uri IN (SELECT data->>'antiphonyPromptUri' FROM prompts WHERE campaign_id = $1)), chat_invites_gone AS (DELETE FROM chat_invites WHERE chat_id IN (${EMPTY_WITHOUT})), fires_gone AS (DELETE FROM whispers WHERE campaign_id IN (${EMPTY_WITHOUT})), chats_gone AS (DELETE FROM chats WHERE id IN (${EMPTY_WITHOUT})), ${each.join(", ")} DELETE FROM campaigns WHERE id = $1`,
      [id],
    );
  }

  private async deleted(where: string, ...values: string[]): Promise<DeletedCampaign[]> {
    const rows = await this.sql.query<{ id: string; data: Campaign; deletedAt: string | Date; questionsGone: boolean }>(
      `SELECT c.id, c.data, d.deleted_at AS "deletedAt", d.questions_gone AS "questionsGone" FROM campaigns c JOIN deleted_campaigns d ON d.campaign_id = c.id WHERE ${where} ORDER BY d.deleted_at DESC`,
      values,
    );
    return rows.map(({ id, data, deletedAt, questionsGone }) => ({ id, campaign: data, questionsGone, deletedAt: new Date(deletedAt).toISOString() }));
  }

  async startChat({ id, name, startedBy, createdAt, members }: Chat, campaignId: string): Promise<void> {
    // One statement, so it's all or nothing, and the rest only happens for whoever put the campaign in.
    await this.sql.query(
      `WITH first AS (INSERT INTO chat_campaigns (campaign_id, chat_id) VALUES ($1, $2) ON CONFLICT (campaign_id) DO NOTHING RETURNING chat_id),
            chat AS (INSERT INTO chats (id, name, started_by, created_at) SELECT chat_id, $3, $6, $4::timestamptz FROM first ON CONFLICT (id) DO NOTHING)
       INSERT INTO chat_members (chat_id, did, admin, character_id, joined_at)
       SELECT first.chat_id, m.did, m.admin, m.character, m."joinedAt"
       FROM first, jsonb_to_recordset($5::jsonb) AS m(did TEXT, admin BOOLEAN, character TEXT, "joinedAt" TIMESTAMPTZ)
       ON CONFLICT (chat_id, did) DO NOTHING`,
      [campaignId, id, name, createdAt, JSON.stringify(members), startedBy],
    );
  }

  async getChatOf(campaignId: string): Promise<string | null> {
    const rows = await this.sql.query<{ chatId: string }>(`SELECT chat_id AS "chatId" FROM chat_campaigns WHERE campaign_id = $1`, [campaignId]);
    return rows[0]?.chatId ?? null;
  }

  async getChat(id: string): Promise<ChatWithCampaigns | null> {
    return (await this.chats("$1", id))[0] ?? null;
  }

  async listChats(did: string): Promise<ChatWithCampaigns[]> {
    return this.chats(THEIR_CHATS, did);
  }

  private async chats(which: string, value: string): Promise<ChatWithCampaigns[]> {
    const iso = (at: string | Date) => new Date(at).toISOString();
    const [chats, members, campaigns] = await Promise.all([
      this.sql.query<{ id: string; name: string; startedBy: string; createdAt: string | Date }>(`SELECT id, name, started_by AS "startedBy", created_at AS "createdAt" FROM chats WHERE id IN (${which}) ORDER BY created_at DESC, id`, [value]),
      this.sql.query<{ chatId: string; did: string; admin: boolean; character: string | null; joinedAt: string | Date; there: boolean | null; lineUri: string | null; saidAt: string | Date | null }>(
        `SELECT chat_id AS "chatId", did, admin, character_id AS "character", joined_at AS "joinedAt", there, uri AS "lineUri", said_at AS "saidAt" FROM chat_members LEFT JOIN chat_fire USING (chat_id, did) LEFT JOIN chat_fire_lines USING (chat_id, did) WHERE chat_id IN (${which}) ORDER BY admin DESC, joined_at, did`,
        [value],
      ),
      this.sql.query<{ chatId: string; id: string }>(`SELECT chat_id AS "chatId", campaign_id AS id FROM chat_campaigns WHERE chat_id IN (${which}) ORDER BY campaign_id`, [value]),
    ]);
    return chats.map((chat) => ({
      ...chat,
      createdAt: iso(chat.createdAt),
      members: members.filter((m) => m.chatId === chat.id).map((m) => ({ did: m.did, admin: m.admin, joinedAt: iso(m.joinedAt), ...(m.character ? { character: m.character } : {}), ...(m.there === null ? {} : { atFire: m.there }), ...(m.lineUri && m.saidAt ? { fireLine: { uri: m.lineUri, at: iso(m.saidAt) } } : {}) })),
      campaigns: campaigns.filter((c) => c.chatId === chat.id).map((c) => c.id),
    }));
  }

  async addChatMember(chatId: string, { did, admin, character, joinedAt }: ChatMember): Promise<void> {
    await this.sql.query(
      `INSERT INTO chat_members (chat_id, did, admin, character_id, joined_at) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (chat_id, did) DO UPDATE SET character_id = COALESCE(chat_members.character_id, EXCLUDED.character_id)`,
      [chatId, did, admin, character ?? null, joinedAt],
    );
  }

  async deleteChatMember(chatId: string, did: string): Promise<void> {
    await this.sql.query("WITH fire AS (DELETE FROM chat_fire WHERE chat_id = $1 AND did = $2), line AS (DELETE FROM chat_fire_lines WHERE chat_id = $1 AND did = $2) DELETE FROM chat_members WHERE chat_id = $1 AND did = $2", [chatId, did]);
  }

  async setChatAdmin(chatId: string, did: string, admin: boolean): Promise<void> {
    await this.sql.query("UPDATE chat_members SET admin = $3 WHERE chat_id = $1 AND did = $2", [chatId, did, admin]);
  }

  async setAtFire(chatId: string, did: string, atFire: boolean): Promise<void> {
    // Only somebody who's in it: they may have just left.
    await this.sql.query(
      `INSERT INTO chat_fire (chat_id, did, there) SELECT chat_id, did, $3 FROM chat_members WHERE chat_id = $1 AND did = $2
       ON CONFLICT (chat_id, did) DO UPDATE SET there = EXCLUDED.there`,
      [chatId, did, atFire],
    );
  }

  async setFireLine(chatId: string, did: string, line: { uri: string; at: string } | null): Promise<void> {
    if (!line) return void (await this.sql.query("DELETE FROM chat_fire_lines WHERE chat_id = $1 AND did = $2", [chatId, did]));
    await this.sql.query(
      `INSERT INTO chat_fire_lines (chat_id, did, uri, said_at) SELECT chat_id, did, $3, $4::timestamptz FROM chat_members WHERE chat_id = $1 AND did = $2
       ON CONFLICT (chat_id, did) DO UPDATE SET uri = EXCLUDED.uri, said_at = EXCLUDED.said_at`,
      [chatId, did, line.uri, line.at],
    );
  }

  async renameChat(chatId: string, name: string): Promise<void> {
    await this.sql.query("UPDATE chats SET name = $2 WHERE id = $1", [chatId, name]);
  }

  async deleteChat(chatId: string): Promise<void> {
    await this.sql.query("WITH invites AS (DELETE FROM chat_invites WHERE chat_id = $1), fire AS (DELETE FROM chat_fire WHERE chat_id = $1), lines AS (DELETE FROM chat_fire_lines WHERE chat_id = $1), prompt AS (DELETE FROM whispers WHERE campaign_id = $1), people AS (DELETE FROM chat_members WHERE chat_id = $1) DELETE FROM chats WHERE id = $1", [chatId]);
  }

  async listCampaignsWithoutChat(limit: number): Promise<Array<{ id: string; campaign: Campaign }>> {
    const rows = await this.sql.query<{ id: string; data: Campaign }>(
      "SELECT id, data FROM campaigns WHERE NOT EXISTS (SELECT 1 FROM chat_campaigns c WHERE c.campaign_id = campaigns.id) ORDER BY created_at LIMIT $1",
      [limit],
    );
    return rows.map((r) => ({ id: r.id, campaign: r.data }));
  }

  async createInvite({ code, chatId, createdBy, createdAt }: Invite): Promise<void> {
    await this.sql.query("INSERT INTO chat_invites (code, chat_id, created_by, created_at) VALUES ($1, $2, $3, $4)", [code, chatId, createdBy, createdAt]);
  }

  async getInvite(code: string): Promise<Invite | null> {
    const [row] = await this.sql.query<Omit<Invite, "createdAt"> & { createdAt: string | Date }>(
      `SELECT code, chat_id AS "chatId", created_by AS "createdBy", created_at AS "createdAt" FROM chat_invites WHERE code = $1`,
      [code],
    );
    return row ? { ...row, createdAt: new Date(row.createdAt).toISOString() } : null;
  }

  async deleteInvites(chatId: string): Promise<void> {
    await this.sql.query("DELETE FROM chat_invites WHERE chat_id = $1", [chatId]);
  }

  async getCharacter(id: string): Promise<CharacterProfile | null> {
    const rows = await this.sql.query<{ data: CharacterProfile }>(
      "SELECT data FROM characters WHERE id = $1",
      [id],
    );
    return rows[0]?.data ?? null;
  }

  async putCharacter(id: string, profile: CharacterProfile): Promise<void> {
    await this.sql.query(
      `INSERT INTO characters (id, player_did, display_name, data, created_at)
       VALUES ($1, $2, $3, $4::jsonb, $5)
       ON CONFLICT (id) DO UPDATE SET player_did = $2, display_name = $3, data = $4::jsonb`,
      [id, profile.player ?? null, profile.displayName, JSON.stringify(profile), profile.createdAt],
    );
  }

  async putSheetVersion(characterId: string, ref: StrongRef, sheet: CharacterSheet): Promise<void> {
    // Plain INSERT, no upsert: a second write to the same URI fails. Versions are immutable.
    await this.sql.query(
      `INSERT INTO sheet_versions (uri, character_id, data, created_at)
       VALUES ($1, $2, $3::jsonb, $4)`,
      [ref.uri, characterId, JSON.stringify({ ref, sheet }), sheet.createdAt],
    );
  }

  async getSheetVersion(uri: string): Promise<SheetVersion | null> {
    const rows = await this.sql.query<{ data: SheetVersion }>("SELECT data FROM sheet_versions WHERE uri = $1", [uri]);
    return rows[0]?.data ?? null;
  }

  async listSheetVersions(characterId: string): Promise<SheetVersion[]> {
    const rows = await this.sql.query<{ data: SheetVersion }>(
      "SELECT data FROM sheet_versions WHERE character_id = $1 ORDER BY created_at ASC, uri ASC",
      [characterId],
    );
    return rows.map((r) => r.data);
  }

  async getSeat(campaignId: string, characterId: string): Promise<CampaignSeat | null> {
    const rows = await this.sql.query<{ data: CampaignSeat }>(
      "SELECT data FROM campaign_seats WHERE campaign_id = $1 AND character_id = $2",
      [campaignId, characterId],
    );
    return rows[0]?.data ?? null;
  }

  async putSeat(campaignId: string, characterId: string, seat: CampaignSeat): Promise<void> {
    await this.sql.query(
      `INSERT INTO campaign_seats (campaign_id, character_id, data, created_at)
       VALUES ($1, $2, $3::jsonb, $4)
       ON CONFLICT (campaign_id, character_id) DO UPDATE SET data = $3::jsonb`,
      [campaignId, characterId, JSON.stringify(seat), seat.createdAt],
    );
  }

  async listSeats(campaignId: string): Promise<Array<{ characterId: string; seat: CampaignSeat }>> {
    const rows = await this.sql.query<{ character_id: string; data: CampaignSeat }>(
      "SELECT character_id, data FROM campaign_seats WHERE campaign_id = $1 ORDER BY character_id",
      [campaignId],
    );
    return rows.map((r) => ({ characterId: r.character_id, seat: r.data }));
  }

  async putAction(campaignId: string, uri: string, action: CampaignAction): Promise<void> {
    // Plain INSERT, no upsert: the log is append-only.
    await this.sql.query(
      `INSERT INTO campaign_actions (uri, campaign_id, data, created_at)
       VALUES ($1, $2, $3::jsonb, $4)`,
      [uri, campaignId, JSON.stringify({ uri, action }), action.createdAt],
    );
  }

  async listActions(campaignId: string): Promise<Array<{ uri: string; action: CampaignAction }>> {
    const rows = await this.sql.query<{ data: { uri: string; action: CampaignAction } }>(
      "SELECT data FROM campaign_actions WHERE campaign_id = $1 ORDER BY created_at ASC, uri ASC",
      [campaignId],
    );
    return rows.map((r) => r.data);
  }

  async getBehavior(characterId: string): Promise<BehaviorModel | null> {
    const rows = await this.sql.query<{ data: BehaviorModel }>(
      "SELECT data FROM character_behaviors WHERE character_id = $1",
      [characterId],
    );
    return rows[0]?.data ?? null;
  }

  async putBehavior(characterId: string, behavior: BehaviorModel): Promise<void> {
    await this.sql.query(
      `INSERT INTO character_behaviors (character_id, data, updated_at)
       VALUES ($1, $2::jsonb, $3)
       ON CONFLICT (character_id) DO UPDATE SET data = $2::jsonb, updated_at = $3`,
      [characterId, JSON.stringify(behavior), behavior.updatedAt],
    );
  }

  async getVoice(characterId: string): Promise<VoiceProfile | null> {
    const rows = await this.sql.query<{ data: VoiceProfile }>(
      "SELECT data FROM voice_profiles WHERE character_id = $1",
      [characterId],
    );
    return rows[0]?.data ?? null;
  }

  async putVoice(characterId: string, voice: VoiceProfile): Promise<void> {
    await this.sql.query(
      `INSERT INTO voice_profiles (character_id, data, created_at)
       VALUES ($1, $2::jsonb, $3)
       ON CONFLICT (character_id) DO UPDATE SET data = $2::jsonb`,
      [characterId, JSON.stringify(voice), voice.createdAt],
    );
  }

  async getCreation(id: string): Promise<Creation | null> {
    const rows = await this.sql.query<{ data: Creation }>("SELECT data FROM creations WHERE id = $1", [id]);
    return rows[0]?.data ?? null;
  }

  async putCreation(id: string, creation: Creation): Promise<void> {
    await this.sql.query(
      `INSERT INTO creations (id, player_did, data, created_at, updated_at)
       VALUES ($1, $2, $3::jsonb, $4, $5)
       ON CONFLICT (id) DO UPDATE SET data = $3::jsonb, updated_at = $5`,
      [id, creation.player, JSON.stringify(creation), creation.createdAt, creation.updatedAt],
    );
  }

  async deleteCreation(id: string): Promise<void> {
    await this.sql.query("DELETE FROM creations WHERE id = $1", [id]);
  }

  async listCreations(playerDid: string): Promise<StoredCreation[]> {
    const rows = await this.sql.query<{ id: string; data: Creation }>(
      "SELECT id, data FROM creations WHERE player_did = $1 ORDER BY created_at DESC, id DESC",
      [playerDid],
    );
    return rows.map((r) => ({ id: r.id, creation: r.data }));
  }

  async listChapters(campaignId: string): Promise<Chapter[]> {
    const rows = await this.sql.query<{ data: Chapter }>(
      "SELECT data FROM chapters WHERE campaign_id = $1 ORDER BY chapter_index ASC",
      [campaignId],
    );
    return rows.map((r) => r.data);
  }

  async putChapter(id: string, chapter: Chapter): Promise<void> {
    const campaignId = chapter.campaign.replace(/^at:\/\//, "");
    await this.sql.query(
      `INSERT INTO chapters (id, campaign_id, chapter_index, data, created_at)
       VALUES ($1, $2, $3, $4::jsonb, $5)
       ON CONFLICT (id) DO UPDATE SET campaign_id = $2, chapter_index = $3, data = $4::jsonb`,
      [id, campaignId, chapter.index, JSON.stringify(chapter), chapter.createdAt],
    );
  }

  async listPrompts(campaignId: string): Promise<Prompt[]> {
    const rows = await this.sql.query<{ data: Prompt }>(
      "SELECT data FROM prompts WHERE campaign_id = $1 ORDER BY created_at ASC",
      [campaignId],
    );
    return rows.map((r) => r.data);
  }

  async putPrompt(id: string, prompt: Prompt): Promise<void> {
    const campaignId = prompt.campaign.replace(/^at:\/\//, "");
    const existing = await this.sql.query<{ campaign_id: string }>(
      "SELECT campaign_id FROM prompts WHERE id = $1",
      [id],
    );
    if (existing[0] && existing[0].campaign_id !== campaignId) {
      throw new Error(`Prompt ${id} belongs to another campaign`);
    }
    await this.sql.query(
      `INSERT INTO prompts (id, campaign_id, data, created_at)
       VALUES ($1, $2, $3::jsonb, $4)
       ON CONFLICT (id) DO UPDATE SET data = $3::jsonb WHERE prompts.campaign_id = $2`,
      [id, campaignId, JSON.stringify(prompt), prompt.createdAt],
    );
  }

  async getPrompt(id: string): Promise<Prompt | null> {
    const rows = await this.sql.query<{ data: Prompt }>(
      "SELECT data FROM prompts WHERE id = $1",
      [id],
    );
    return rows[0]?.data ?? null;
  }

  async listPlaces(campaignId: string): Promise<Place[]> {
    const rows = await this.sql.query<{ data: Place }>("SELECT data FROM places WHERE campaign_id = $1 ORDER BY place_index ASC", [campaignId]);
    return rows.map((r) => r.data);
  }

  async putPlace(campaignId: string, place: Place): Promise<void> {
    await this.sql.query(
      `INSERT INTO places (campaign_id, place_index, data, created_at)
       VALUES ($1, $2, $3::jsonb, $4)
       ON CONFLICT (campaign_id, place_index) DO UPDATE SET data = $3::jsonb`,
      [campaignId, place.index, JSON.stringify(place), place.createdAt],
    );
  }

  async getHeard(campaignId: string, playerDid: string): Promise<number> {
    const rows = await this.sql.query<{ chapter_index: number }>(
      "SELECT chapter_index FROM heard_chapters WHERE campaign_id = $1 AND player_did = $2",
      [campaignId, playerDid],
    );
    return rows[0]?.chapter_index ?? 0;
  }

  async putHeard(campaignId: string, playerDid: string, chapterIndex: number): Promise<void> {
    await this.sql.query(
      `INSERT INTO heard_chapters (campaign_id, player_did, chapter_index)
       VALUES ($1, $2, $3)
       ON CONFLICT (campaign_id, player_did) DO UPDATE SET chapter_index = GREATEST(heard_chapters.chapter_index, $3)`,
      [campaignId, playerDid, chapterIndex],
    );
  }

  async getHandles(dids: string[]): Promise<Map<string, string>> {
    const rows = await this.sql.query<{ did: string; handle: string }>("SELECT did, handle FROM handles WHERE did = ANY($1::text[])", [dids]);
    return new Map(rows.map((r) => [r.did, r.handle]));
  }

  async keepHandle(did: string, handle: string, signedInAt: string): Promise<string> {
    await this.sql.query(
      `INSERT INTO handles (did, handle, signed_in_at) VALUES ($1, $2, $3)
       ON CONFLICT (did) DO UPDATE SET handle = $2, signed_in_at = $3 WHERE handles.signed_in_at <= $3`,
      [did, handle, signedInAt],
    );
    return (await this.getHandles([did])).get(did) ?? handle;
  }

  async getSealImprint(playerDid: string): Promise<SealImprint | null> {
    const rows = await this.sql.query<{ data: SealImprint }>("SELECT data FROM seal_imprints WHERE player_did = $1", [playerDid]);
    return rows[0]?.data ?? null;
  }

  async getLessons(playerDid: string): Promise<string[]> {
    const rows = await this.sql.query<{ lesson: string }>("SELECT lesson FROM lessons WHERE player_did = $1", [playerDid]);
    return rows.map((r) => r.lesson);
  }

  async learnLesson(playerDid: string, lesson: string): Promise<void> {
    await this.sql.query("INSERT INTO lessons (player_did, lesson) VALUES ($1, $2) ON CONFLICT DO NOTHING", [playerDid, lesson]);
  }

  async putSealImprint(playerDid: string, imprint: SealImprint): Promise<void> {
    await this.sql.query(
      `INSERT INTO seal_imprints (player_did, data)
       VALUES ($1, $2::jsonb)
       ON CONFLICT (player_did) DO UPDATE SET data = $2::jsonb`,
      [playerDid, JSON.stringify(imprint)],
    );
  }

  async listWorkingChapters(): Promise<Array<{ id: string; chapter: Chapter }>> {
    const rows = await this.sql.query<{ id: string; data: Chapter }>("SELECT id, data FROM chapters WHERE data->>'status' IN ('writing', 'rendering')");
    return rows.map(({ id, data }) => ({ id, chapter: data }));
  }

  async getPublication(characterId: string): Promise<Publication | null> {
    const rows = await this.sql.query<{ data: Publication }>("SELECT data FROM publications WHERE character_id = $1", [characterId]);
    return rows[0]?.data ?? null;
  }

  async putPublication(characterId: string, publication: Publication): Promise<void> {
    await this.sql.query(
      `INSERT INTO publications (character_id, state, retry_at, data) VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (character_id) DO UPDATE SET state = $2, retry_at = $3, data = $4::jsonb`,
      [characterId, publication.state, publication.retryAt, JSON.stringify(publication)],
    );
  }

  async listDuePublications(now: string, limit: number): Promise<string[]> {
    const rows = await this.sql.query<{ id: string }>(
      "SELECT character_id AS id FROM publications WHERE state != 'done' AND retry_at <= $1 ORDER BY retry_at LIMIT $2",
      [now, limit],
    );
    return rows.map((r) => r.id);
  }

  async listFailures(): Promise<Failure[]> {
    return (await this.sql.query<{ data: Failure }>("SELECT data FROM failures ORDER BY data->>'lastAt' DESC")).map((r) => r.data);
  }

  async putFailure(failure: Failure): Promise<void> {
    await this.sql.query("INSERT INTO failures (kind, data) VALUES ($1, $2) ON CONFLICT (kind) DO UPDATE SET data = EXCLUDED.data", [
      failure.kind,
      JSON.stringify(failure),
    ]);
  }

  async deleteFailure(kind: FailureKind): Promise<void> {
    await this.sql.query("DELETE FROM failures WHERE kind = $1", [kind]);
  }

  async listHosts(): Promise<Host[]> {
    return (await this.sql.query<{ data: Host }>("SELECT data FROM hosts ORDER BY data->>'addedAt'")).map((r) => r.data);
  }

  async isHost(did: string): Promise<boolean> {
    return (await this.sql.query("SELECT 1 FROM hosts WHERE did = $1", [did])).length > 0;
  }

  async putHost(host: Host): Promise<void> {
    await this.sql.query("INSERT INTO hosts (did, data) VALUES ($1, $2) ON CONFLICT (did) DO UPDATE SET data = EXCLUDED.data", [host.did, JSON.stringify(host)]);
  }

  async deleteHost(did: string): Promise<void> {
    await this.sql.query("DELETE FROM hosts WHERE did = $1", [did]);
  }

  async putPushSubscription(playerDid: string, subscription: PushSubscription): Promise<void> {
    await this.sql.query(
      `INSERT INTO push_subscriptions (endpoint, player_did, data)
       VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (endpoint) DO UPDATE SET player_did = $2, data = $3::jsonb`,
      [subscription.endpoint, playerDid, JSON.stringify(subscription)],
    );
  }

  async listPushSubscriptions(playerDid: string): Promise<PushSubscription[]> {
    const rows = await this.sql.query<{ data: PushSubscription }>(
      "SELECT data FROM push_subscriptions WHERE player_did = $1 LIMIT 20",
      [playerDid],
    );
    return rows.map((r) => r.data);
  }

  async deletePushSubscription(playerDid: string, endpoint: string): Promise<void> {
    await this.sql.query("DELETE FROM push_subscriptions WHERE endpoint = $1 AND player_did = $2", [endpoint, playerDid]);
  }

  async listQuestionCopies(promptUri: string): Promise<Map<string, Whisper>> {
    const rows = await this.sql.query<{ did: string; data: Whisper }>("SELECT player_did AS did, data FROM question_copies WHERE prompt_uri = $1", [promptUri]);
    return new Map(rows.map((r) => [r.did, r.data]));
  }

  async claimQuestionCopy(promptUri: string, playerDid: string, copy: Whisper): Promise<Whisper> {
    await this.sql.query(
      `INSERT INTO question_copies (prompt_uri, player_did, data) VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (prompt_uri, player_did) DO NOTHING`,
      [promptUri, playerDid, JSON.stringify(copy)],
    );
    return (await this.listQuestionCopies(promptUri)).get(playerDid) ?? copy;
  }

  async getPrivateSpace(campaignId: string, playerDid: string): Promise<string | null> {
    const [row] = await this.sql.query<{ data: string }>("SELECT data FROM private_spaces WHERE campaign_id = $1 AND player_did = $2", [campaignId, playerDid]);
    return row?.data ?? null;
  }

  async claimPrivateSpace(campaignId: string, playerDid: string, space: string): Promise<string> {
    await this.sql.query(
      "INSERT INTO private_spaces (campaign_id, player_did, data) VALUES ($1, $2, $3::jsonb) ON CONFLICT (campaign_id, player_did) DO NOTHING",
      [campaignId, playerDid, JSON.stringify(space)],
    );
    return (await this.getPrivateSpace(campaignId, playerDid)) ?? space;
  }

  async findPrivateSpace(space: string): Promise<{ campaignId: string; did: string } | null> {
    const [row] = await this.sql.query<{ campaign_id: string; player_did: string }>("SELECT campaign_id, player_did FROM private_spaces WHERE data = $1::jsonb", [JSON.stringify(space)]);
    return row ? { campaignId: row.campaign_id, did: row.player_did } : null;
  }

  async listPrivateSpaces(campaignId: string): Promise<Array<{ did: string; space: string }>> {
    const rows = await this.sql.query<{ player_did: string; data: string }>("SELECT player_did, data FROM private_spaces WHERE campaign_id = $1 ORDER BY player_did", [campaignId]);
    return rows.map((r) => ({ did: r.player_did, space: r.data }));
  }

  async claimSpaceKey({ did, campaignId = "" }: SpaceOwner, key: string): Promise<string> {
    await this.sql.query("INSERT INTO space_keys (campaign_id, player_did, data) VALUES ($1, $2, $3::jsonb) ON CONFLICT (campaign_id, player_did) DO NOTHING", [campaignId, did, JSON.stringify(key)]);
    const [row] = await this.sql.query<{ data: string }>("SELECT data FROM space_keys WHERE campaign_id = $1 AND player_did = $2", [campaignId, did]);
    return row?.data ?? key;
  }

  async findSpaceKey(key: string): Promise<SpaceOwner | null> {
    const [row] = await this.sql.query<{ campaign_id: string; player_did: string }>("SELECT campaign_id, player_did FROM space_keys WHERE data = $1::jsonb", [JSON.stringify(key)]);
    return row ? { did: row.player_did, ...(row.campaign_id ? { campaignId: row.campaign_id } : {}) } : null;
  }

  async listSpaceKeys(campaignId: string): Promise<Array<{ did: string; key: string }>> {
    return this.sql.query<{ did: string; key: string }>("SELECT player_did AS did, data AS key FROM space_keys WHERE campaign_id = $1", [campaignId]);
  }

  async deleteSpaceKey(key: string): Promise<void> {
    await this.sql.query("DELETE FROM space_keys WHERE data = $1::jsonb", [JSON.stringify(key)]);
  }

  async listWhispers(campaignId: string): Promise<Array<{ whose: string; whisper: Whisper }>> {
    return this.sql.query<{ whose: string; whisper: Whisper }>("SELECT player_did AS whose, data AS whisper FROM whispers WHERE campaign_id = $1", [campaignId]);
  }

  async getWhisper(campaignId: string, playerDid: string): Promise<Whisper | null> {
    const rows = await this.sql.query<{ data: Whisper }>(
      "SELECT data FROM whispers WHERE campaign_id = $1 AND player_did = $2",
      [campaignId, playerDid],
    );
    return rows[0]?.data ?? null;
  }

  async claimWhisper(campaignId: string, playerDid: string, whisper: Whisper): Promise<Whisper> {
    await this.sql.query(
      `INSERT INTO whispers (campaign_id, player_did, data, created_at)
       VALUES ($1, $2, $3::jsonb, $4)
       ON CONFLICT (campaign_id, player_did) DO NOTHING`,
      [campaignId, playerDid, JSON.stringify(whisper), whisper.createdAt],
    );
    return (await this.getWhisper(campaignId, playerDid)) ?? whisper;
  }

  async listKeptAnswers(campaignId: string, promptUri = ""): Promise<KeptAnswer[]> {
    const rows = await this.sql.query<{ data: KeptAnswer }>(
      "SELECT data FROM kept_answers WHERE campaign_id = $1 AND prompt_uri = $2 ORDER BY created_at, uri",
      [campaignId, promptUri],
    );
    return rows.map((r) => r.data);
  }

  async listKeptBy(campaignId: string, playerDid: string): Promise<KeptAnswer[]> {
    const rows = await this.sql.query<{ data: KeptAnswer }>(
      "SELECT data FROM kept_answers WHERE campaign_id = $1 AND data->>'player' = $2 ORDER BY created_at, uri",
      [campaignId, playerDid],
    );
    return rows.map((r) => r.data);
  }

  async listTalk(campaignId: string): Promise<TalkNote[]> {
    const rows = await this.sql.query<{ data: TalkNote }>("SELECT data FROM table_talk WHERE campaign_id = $1 ORDER BY created_at, uri", [campaignId]);
    return rows.map((r) => r.data);
  }

  async putTalk(campaignId: string, note: TalkNote): Promise<void> {
    await this.sql.query("INSERT INTO table_talk (uri, campaign_id, data, created_at) VALUES ($1, $2, $3::jsonb, $4) ON CONFLICT (uri) DO UPDATE SET data = excluded.data", [note.uri, campaignId, JSON.stringify(note), note.createdAt]);
  }

  async deleteTalk(uri: string): Promise<void> {
    await this.sql.query("DELETE FROM table_talk WHERE uri = $1", [uri]);
  }

  async listToForget(limit: number): Promise<ToForget[]> {
    return (await this.sql.query<{ data: ToForget }>("SELECT data FROM to_forget ORDER BY added_at, uri LIMIT $1", [limit])).map((r) => r.data);
  }

  async putToForget(recording: ToForget, addedAt: string): Promise<void> {
    await this.sql.query(
      "INSERT INTO to_forget (uri, data, added_at) VALUES ($1, $2::jsonb, $3) ON CONFLICT (uri) DO UPDATE SET data = EXCLUDED.data, added_at = EXCLUDED.added_at",
      [recording.uri, JSON.stringify(recording), addedAt],
    );
  }

  async deleteToForget(uri: string): Promise<void> {
    await this.sql.query("DELETE FROM to_forget WHERE uri = $1", [uri]);
  }

  async listAccessChanges(limit: number): Promise<string[]> {
    const rows = await this.sql.query<{ campaign_id: string }>("SELECT campaign_id FROM access_changes ORDER BY added_at, campaign_id LIMIT $1", [limit]);
    return rows.map((r) => r.campaign_id);
  }

  async putAccessChange(campaignId: string, at: string): Promise<void> {
    await this.sql.query("INSERT INTO access_changes (campaign_id, added_at) VALUES ($1, $2) ON CONFLICT (campaign_id) DO UPDATE SET added_at = EXCLUDED.added_at", [campaignId, at]);
  }

  async deleteAccessChange(campaignId: string): Promise<void> {
    await this.sql.query("DELETE FROM access_changes WHERE campaign_id = $1", [campaignId]);
  }

  async findKeptAnswer(uri: string): Promise<{ campaignId: string; promptUri?: string } | null> {
    const [row] = await this.sql.query<{ campaign_id: string; prompt_uri: string }>("SELECT campaign_id, prompt_uri FROM kept_answers WHERE uri = $1", [uri]);
    return row ? { campaignId: row.campaign_id, ...(row.prompt_uri ? { promptUri: row.prompt_uri } : {}) } : null;
  }

  async putKeptAnswer(campaignId: string, promptUri: string | undefined, answer: KeptAnswer): Promise<void> {
    await this.sql.query("INSERT INTO kept_answers (uri, campaign_id, prompt_uri, data, created_at) VALUES ($1, $2, $3, $4::jsonb, $5)", [
      answer.uri,
      campaignId,
      promptUri ?? "",
      JSON.stringify(answer),
      answer.createdAt,
    ]);
  }

  async deleteKeptAnswer(uri: string): Promise<void> {
    await this.sql.query("DELETE FROM kept_answers WHERE uri = $1", [uri]);
  }
}

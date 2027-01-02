/**
 * The slice of Cloudflare's D1 binding the D1 adapters use.
 *
 * Declared here rather than pulled from `@cloudflare/workers-types` so the
 * orchestrator still typechecks as a Node service, and so the tests can hand in
 * a small `node:sqlite` stand-in (see `d1-test-db.ts`).
 */
export interface D1Result<T> {
  results: T[];
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<unknown>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch(statements: D1PreparedStatement[]): Promise<unknown[]>;
}

/**
 * SQLite schema for D1: the Postgres schema (`../postgres/migrate.ts`) with JSONB stored as TEXT and
 * timestamps as ISO strings (they sort correctly as text).
 *
 * Every statement is idempotent, so `migrateD1` runs on the first request each
 * isolate serves, the same way the Node service runs `runMigrations` on boot.
 * TODO(bardcast): move to `wrangler d1 migrations` once the schema starts
 * changing shape rather than only growing.
 */
export const D1_SCHEMA: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS campaigns (
    id TEXT PRIMARY KEY,
    dm_did TEXT NOT NULL,
    title TEXT NOT NULL,
    data TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_campaigns_dm_did ON campaigns (dm_did)`,
  // Campaigns their DM has deleted, until they're gone for good. Apart from the campaign, so saving one can't undo it (use-cases/deleting.ts).
  `CREATE TABLE IF NOT EXISTS deleted_campaigns (
    campaign_id TEXT PRIMARY KEY,
    deleted_at TEXT NOT NULL,
    questions_gone INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS characters (
    id TEXT PRIMARY KEY,
    player_did TEXT,
    display_name TEXT NOT NULL,
    data TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_characters_player_did ON characters (player_did)`,
  // Player-owned sheet versions (insert-only; the profile points at the
  // current one) and campaign seats branched from them. These replace the old
  // campaign-scoped `character_sheets` table, which existing databases keep but
  // nothing reads (docs/character-creation.md).
  `CREATE TABLE IF NOT EXISTS sheet_versions (
    uri TEXT PRIMARY KEY,
    character_id TEXT NOT NULL,
    data TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_sheet_versions_character ON sheet_versions (character_id)`,
  // The campaign's action log: append-only. Seat state is derived from it.
  `CREATE TABLE IF NOT EXISTS campaign_actions (
    uri TEXT PRIMARY KEY,
    campaign_id TEXT NOT NULL,
    data TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_campaign_actions_campaign ON campaign_actions (campaign_id)`,
  `CREATE TABLE IF NOT EXISTS campaign_seats (
    campaign_id TEXT NOT NULL,
    character_id TEXT NOT NULL,
    data TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (campaign_id, character_id)
  )`,
  `CREATE TABLE IF NOT EXISTS character_behaviors (
    character_id TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS voice_profiles (
    character_id TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS creations (
    id TEXT PRIMARY KEY,
    player_did TEXT NOT NULL,
    data TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_creations_player_did ON creations (player_did)`,
  `CREATE TABLE IF NOT EXISTS chapters (
    id TEXT PRIMARY KEY,
    campaign_id TEXT NOT NULL,
    chapter_index INTEGER NOT NULL,
    data TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (campaign_id, chapter_index)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_chapters_campaign_id ON chapters (campaign_id)`,
  `CREATE TABLE IF NOT EXISTS prompts (
    id TEXT PRIMARY KEY,
    campaign_id TEXT NOT NULL,
    data TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_prompts_campaign_id ON prompts (campaign_id)`,
  // Where the party lingers between chapters (docs/places.md).
  `CREATE TABLE IF NOT EXISTS places (
    campaign_id TEXT NOT NULL,
    place_index INTEGER NOT NULL,
    data TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (campaign_id, place_index)
  )`,
  // The last chapter each player has played, so a new episode is new on every device.
  `CREATE TABLE IF NOT EXISTS heard_chapters (
    campaign_id TEXT NOT NULL,
    player_did TEXT NOT NULL,
    chapter_index INTEGER NOT NULL,
    PRIMARY KEY (campaign_id, player_did)
  )`,
  // The handle each person last signed in with. The DID is who they are; this is only for showing.
  `CREATE TABLE IF NOT EXISTS handles (
    did TEXT PRIMARY KEY,
    handle TEXT NOT NULL,
    signed_in_at TEXT NOT NULL
  )`,
  // What each player's voice pressed into their seal.
  `CREATE TABLE IF NOT EXISTS seal_imprints (
    player_did TEXT PRIMARY KEY,
    data TEXT NOT NULL
  )`,
  // What each player has been shown about the chat (packages/domain/src/lessons.ts).
  `CREATE TABLE IF NOT EXISTS lessons (
    player_did TEXT NOT NULL,
    lesson TEXT NOT NULL,
    PRIMARY KEY (player_did, lesson)
  )`,
  // Who may host campaigns (use-cases/hosts.ts).
  `CREATE TABLE IF NOT EXISTS hosts (
    did TEXT PRIMARY KEY,
    data TEXT NOT NULL
  )`,
  // What has gone wrong lately, one row per kind (use-cases/failures.ts).
  `CREATE TABLE IF NOT EXISTS failures (
    kind TEXT PRIMARY KEY,
    data TEXT NOT NULL
  )`,
  // Characters whose player wants them in their own account, and how far that's got.
  `CREATE TABLE IF NOT EXISTS publications (
    character_id TEXT PRIMARY KEY,
    state TEXT NOT NULL,
    retry_at TEXT NOT NULL,
    data TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_publications_due ON publications (state, retry_at)`,
  // Devices players turned alerts on for.
  `CREATE TABLE IF NOT EXISTS push_subscriptions (
    endpoint TEXT PRIMARY KEY,
    player_did TEXT NOT NULL,
    data TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_push_subscriptions_player_did ON push_subscriptions (player_did)`,
  // Each player's own copy of a question the DM asked several of them privately (use-cases/private-questions.ts).
  `CREATE TABLE IF NOT EXISTS question_copies (
    prompt_uri TEXT NOT NULL,
    player_did TEXT NOT NULL,
    data TEXT NOT NULL,
    PRIMARY KEY (prompt_uri, player_did)
  )`,
  // Each player's open line to a campaign's DM (use-cases/secrets.ts).
  `CREATE TABLE IF NOT EXISTS whispers (
    campaign_id TEXT NOT NULL,
    player_did TEXT NOT NULL,
    data TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (campaign_id, player_did)
  )`,
  // Each player's private space with their DM, in the DM's account (use-cases/campaign-space.ts).
  `CREATE TABLE IF NOT EXISTS private_spaces (
    campaign_id TEXT NOT NULL,
    player_did TEXT NOT NULL,
    data TEXT NOT NULL,
    PRIMARY KEY (campaign_id, player_did)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_private_spaces_space ON private_spaces (data)`,
  // The key of each player's spaces at Antiphony, by campaign ('' for making characters) (use-cases/antiphony-spaces.ts).
  `CREATE TABLE IF NOT EXISTS space_keys (
    campaign_id TEXT NOT NULL,
    player_did TEXT NOT NULL,
    data TEXT NOT NULL,
    PRIMARY KEY (campaign_id, player_did)
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_space_keys_key ON space_keys (data)`,
  // Answers and secrets saved in players' own accounts, by the question ('' for a secret) (use-cases/campaign-space.ts).
  `CREATE TABLE IF NOT EXISTS kept_answers (
    uri TEXT PRIMARY KEY,
    campaign_id TEXT NOT NULL,
    prompt_uri TEXT NOT NULL,
    data TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_kept_answers_prompt ON kept_answers (campaign_id, prompt_uri, created_at)`,
  // What people say under a campaign's posts: where each is and whose, not what was said (use-cases/chat.ts).
  `CREATE TABLE IF NOT EXISTS table_talk (
    uri TEXT PRIMARY KEY,
    campaign_id TEXT NOT NULL,
    data TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_table_talk_campaign ON table_talk (campaign_id, created_at)`,
  // What Antiphony has still to delete: where each recording is, and nothing about it (use-cases/forgetting.ts).
  `CREATE TABLE IF NOT EXISTS to_forget (
    uri TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    added_at TEXT NOT NULL
  )`,
  // Campaigns Bouncer has still to hear about (use-cases/access-changes.ts).
  `CREATE TABLE IF NOT EXISTS access_changes (
    campaign_id TEXT PRIMARY KEY,
    added_at TEXT NOT NULL
  )`,
  // Who's together, and what they play (use-cases/chats.ts). Members are rows, so two joining at once can't undo each other.
  `CREATE TABLE IF NOT EXISTS chats (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    started_by TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS chat_members (
    chat_id TEXT NOT NULL,
    did TEXT NOT NULL,
    admin INTEGER NOT NULL DEFAULT 0,
    character_id TEXT,
    joined_at TEXT NOT NULL,
    PRIMARY KEY (chat_id, did)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_chat_members_did ON chat_members (did)`,
  // Who's said whether they may be seen at the fire (use-cases/fire.ts).
  `CREATE TABLE IF NOT EXISTS chat_fire (
    chat_id TEXT NOT NULL,
    did TEXT NOT NULL,
    there INTEGER NOT NULL,
    PRIMARY KEY (chat_id, did)
  )`,
  `CREATE TABLE IF NOT EXISTS chat_fire_lines (
    chat_id TEXT NOT NULL,
    did TEXT NOT NULL,
    uri TEXT NOT NULL,
    said_at TEXT NOT NULL,
    PRIMARY KEY (chat_id, did)
  )`,
  `CREATE TABLE IF NOT EXISTS chat_campaigns (
    campaign_id TEXT PRIMARY KEY,
    chat_id TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_chat_campaigns_chat_id ON chat_campaigns (chat_id)`,
  `CREATE TABLE IF NOT EXISTS chat_invites (
    code TEXT PRIMARY KEY,
    chat_id TEXT NOT NULL,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
];

export async function migrateD1(db: D1Database): Promise<void> {
  await db.batch(D1_SCHEMA.map((sql) => db.prepare(sql)));
}

/** Parse a TEXT JSON column. A row we cannot parse is a row we cannot use. */
export function parseJson<T>(raw: string | null | undefined): T | null {
  if (raw == null) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

import type { SqlClient } from "../../ports/sql-client.js";
import type { Store } from "../../ports/store.js";
import type { Campaign, CampaignSeat, CharacterProfile } from "@bardcast/domain";

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS campaigns (
    id VARCHAR(128) PRIMARY KEY,
    dm_did VARCHAR(256) NOT NULL,
    title VARCHAR(200) NOT NULL,
    data JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_campaigns_dm_did ON campaigns (dm_did);

-- Campaigns their DM has deleted, until they're gone for good.
CREATE TABLE IF NOT EXISTS deleted_campaigns (
    campaign_id VARCHAR(128) PRIMARY KEY,
    deleted_at TIMESTAMPTZ NOT NULL,
    questions_gone BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS characters (
    id VARCHAR(128) PRIMARY KEY,
    player_did VARCHAR(256),
    display_name VARCHAR(120) NOT NULL,
    data JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_characters_player_did ON characters (player_did);

-- Player-owned sheet versions (insert-only, and the profile points at the current
-- one) and campaign seats branched from them. These replace the old
-- campaign-scoped character_sheets table, which existing databases keep but
-- nothing reads (docs/character-creation.md).
CREATE TABLE IF NOT EXISTS sheet_versions (
    uri VARCHAR(512) PRIMARY KEY,
    character_id VARCHAR(128) NOT NULL,
    data JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sheet_versions_character ON sheet_versions (character_id);

-- The campaign's action log: append-only. Seat state is derived from it.
CREATE TABLE IF NOT EXISTS campaign_actions (
    uri VARCHAR(512) PRIMARY KEY,
    campaign_id VARCHAR(128) NOT NULL,
    data JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_campaign_actions_campaign ON campaign_actions (campaign_id);

CREATE TABLE IF NOT EXISTS campaign_seats (
    campaign_id VARCHAR(128) NOT NULL,
    character_id VARCHAR(128) NOT NULL,
    data JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (campaign_id, character_id)
);

CREATE TABLE IF NOT EXISTS character_behaviors (
    character_id VARCHAR(128) PRIMARY KEY,
    data JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS voice_profiles (
    character_id VARCHAR(128) PRIMARY KEY,
    data JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Characters being made in session zero (docs/character-creation.md). App
-- state only: confirming one writes a profile and a sheet version.
CREATE TABLE IF NOT EXISTS creations (
    id VARCHAR(128) PRIMARY KEY,
    player_did VARCHAR(256) NOT NULL,
    data JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_creations_player_did ON creations (player_did);

CREATE TABLE IF NOT EXISTS chapters (
    id VARCHAR(128) PRIMARY KEY,
    campaign_id VARCHAR(128) NOT NULL,
    chapter_index INT NOT NULL,
    data JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_chapters_campaign_index UNIQUE (campaign_id, chapter_index)
);

CREATE INDEX IF NOT EXISTS idx_chapters_campaign_id ON chapters (campaign_id);

CREATE TABLE IF NOT EXISTS prompts (
    id VARCHAR(128) PRIMARY KEY,
    campaign_id VARCHAR(128) NOT NULL,
    data JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_prompts_campaign_id ON prompts (campaign_id);

-- Where the party lingers between chapters (docs/places.md).
CREATE TABLE IF NOT EXISTS places (
    campaign_id VARCHAR(128) NOT NULL,
    place_index INT NOT NULL,
    data JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (campaign_id, place_index)
);

-- The last chapter each player has played, so a new episode is new on every device.
CREATE TABLE IF NOT EXISTS heard_chapters (
    campaign_id VARCHAR(128) NOT NULL,
    player_did VARCHAR(256) NOT NULL,
    chapter_index INT NOT NULL,
    PRIMARY KEY (campaign_id, player_did)
);

-- The handle each person last signed in with. The DID is who they are. This is only for showing.
CREATE TABLE IF NOT EXISTS handles (
    did VARCHAR(256) PRIMARY KEY,
    handle VARCHAR(253) NOT NULL,
    signed_in_at TIMESTAMPTZ NOT NULL
);

-- What each player's voice pressed into their seal.
CREATE TABLE IF NOT EXISTS lessons (
  player_did TEXT NOT NULL,
  lesson TEXT NOT NULL,
  PRIMARY KEY (player_did, lesson)
);

CREATE TABLE IF NOT EXISTS seal_imprints (
    player_did VARCHAR(256) PRIMARY KEY,
    data JSONB NOT NULL
);

-- Each player's own copy of a question the DM asked several of them privately.
CREATE TABLE IF NOT EXISTS question_copies (
    prompt_uri VARCHAR(512) NOT NULL,
    player_did VARCHAR(256) NOT NULL,
    data JSONB NOT NULL,
    PRIMARY KEY (prompt_uri, player_did)
);

-- Characters whose player wants them in their own account, and how far that's got.
CREATE TABLE IF NOT EXISTS publications (
    character_id VARCHAR(128) PRIMARY KEY,
    state TEXT NOT NULL,
    retry_at TIMESTAMPTZ NOT NULL,
    data JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_publications_due ON publications (state, retry_at);

-- Who may host campaigns (use-cases/hosts.ts).
CREATE TABLE IF NOT EXISTS hosts (
  did VARCHAR(256) PRIMARY KEY,
  data JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS failures (
  kind TEXT PRIMARY KEY,
  data JSONB NOT NULL
);

-- Devices players turned alerts on for.
CREATE TABLE IF NOT EXISTS push_subscriptions (
    endpoint VARCHAR(2000) PRIMARY KEY,
    player_did VARCHAR(256) NOT NULL,
    data JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_player_did ON push_subscriptions (player_did);

-- Each player's open line to a campaign's DM (use-cases/secrets.ts).
CREATE TABLE IF NOT EXISTS whispers (
    campaign_id VARCHAR(128) NOT NULL,
    player_did VARCHAR(256) NOT NULL,
    data JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (campaign_id, player_did)
);

-- Each player's private space with their DM, in the DM's account.
CREATE TABLE IF NOT EXISTS private_spaces (
    campaign_id VARCHAR(128) NOT NULL,
    player_did VARCHAR(256) NOT NULL,
    data JSONB NOT NULL,
    PRIMARY KEY (campaign_id, player_did)
);
CREATE INDEX IF NOT EXISTS idx_private_spaces_space ON private_spaces (data);

-- The key of each player's spaces at Antiphony, by campaign ('' for making characters).
CREATE TABLE IF NOT EXISTS space_keys (
    campaign_id VARCHAR(128) NOT NULL,
    player_did VARCHAR(256) NOT NULL,
    data JSONB NOT NULL,
    PRIMARY KEY (campaign_id, player_did)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_space_keys_key ON space_keys (data);

-- Answers and secrets saved in players' own accounts, by the question ('' for a secret).
CREATE TABLE IF NOT EXISTS kept_answers (
    uri VARCHAR(512) PRIMARY KEY,
    campaign_id VARCHAR(128) NOT NULL,
    prompt_uri VARCHAR(512) NOT NULL,
    data JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_kept_answers_prompt ON kept_answers (campaign_id, prompt_uri, created_at);

-- What people say under a campaign's posts: where each is and whose, not what was said.
CREATE TABLE IF NOT EXISTS table_talk (
    uri VARCHAR(512) PRIMARY KEY,
    campaign_id VARCHAR(128) NOT NULL,
    data JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_table_talk_campaign ON table_talk (campaign_id, created_at);

-- What Antiphony has still to delete.
CREATE TABLE IF NOT EXISTS to_forget (
    uri VARCHAR(512) PRIMARY KEY,
    data JSONB NOT NULL,
    added_at TIMESTAMPTZ NOT NULL
);

-- Campaigns Bouncer has still to hear about.
CREATE TABLE IF NOT EXISTS access_changes (
    campaign_id VARCHAR(128) PRIMARY KEY,
    added_at TIMESTAMPTZ NOT NULL
);

-- Who's together, and what they play. Members are rows, so two joining at once can't undo each other.
CREATE TABLE IF NOT EXISTS chats (
    id VARCHAR(128) PRIMARY KEY,
    name VARCHAR(200) NOT NULL,
    started_by VARCHAR(256) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_members (
    chat_id VARCHAR(128) NOT NULL,
    did VARCHAR(256) NOT NULL,
    admin BOOLEAN NOT NULL DEFAULT FALSE,
    character_id VARCHAR(128),
    joined_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (chat_id, did)
);

CREATE INDEX IF NOT EXISTS idx_chat_members_did ON chat_members (did);

-- Who's said whether they may be seen at the fire.
CREATE TABLE IF NOT EXISTS chat_fire (
    chat_id VARCHAR(128) NOT NULL,
    did VARCHAR(256) NOT NULL,
    there BOOLEAN NOT NULL,
    PRIMARY KEY (chat_id, did)
);

CREATE TABLE IF NOT EXISTS chat_fire_lines (
    chat_id VARCHAR(128) NOT NULL,
    did VARCHAR(256) NOT NULL,
    uri TEXT NOT NULL,
    said_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (chat_id, did)
);

CREATE TABLE IF NOT EXISTS chat_campaigns (
    campaign_id VARCHAR(128) PRIMARY KEY,
    chat_id VARCHAR(128) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chat_campaigns_chat_id ON chat_campaigns (chat_id);

CREATE TABLE IF NOT EXISTS chat_invites (
    code VARCHAR(64) PRIMARY KEY,
    chat_id VARCHAR(128) NOT NULL,
    created_by VARCHAR(256) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL
);
`;

/**
 * Runs DDL statements to ensure all tables and indexes exist.
 */
export async function runMigrations(sql: SqlClient): Promise<void> {
  const statements = SCHEMA_SQL.split(";")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  for (const statement of statements) {
    await sql.query(statement);
  }
}

/**
 * Seeds the canonical Sir Gawain and the Green Knight starter campaign.
 */
export async function seedGawainCampaign(store: Store): Promise<void> {
  const campaignId = "gawain-green-knight";
  const existing = await store.getCampaign(campaignId);
  if (existing) return;

  const now = new Date().toISOString();
  const dmDid = "did:example:dm-wren";

  const partyCharacterIds = ["gawain", "ysolde", "cadoc", "morwen"];
  const campaign: Campaign = {
    title: "Sir Gawain and the Green Knight",
    dm: dmDid,
    premise: "Christmas to Christmas · Arthurian quest across the Wilderness of Wirral to the Green Chapel.",
    party: partyCharacterIds.map((id) => `at://${id}`),
    calendar: "Arthurian Lunar",
    createdAt: now,
  };

  await store.putCampaign(campaignId, campaign);

  const characterProfiles: Array<{ id: string; profile: CharacterProfile }> = [
    {
      id: "gawain",
      profile: {
        player: "did:example:theo",
        displayName: "Sir Gawain",
        concept: "Arthur's nephew, sworn to keep a bargain he doesn't understand.",
        pronouns: "he/him",
        drives: [
          "Keep his word, even to a monster.",
          "Be worthy of the pentangle on his shield.",
          "Get through the year without anyone seeing him afraid.",
        ],
        createdAt: now,
      },
    },
    {
      id: "ysolde",
      profile: {
        player: "did:example:priya",
        displayName: "Ysolde the Herald",
        concept: "Court chronicler who records vows that cannot be unmade.",
        pronouns: "she/her",
        drives: ["Witness the truth of Arthur's court.", "Protect Gawain from hubris."],
        createdAt: now,
      },
    },
    {
      id: "cadoc",
      profile: {
        player: "did:example:sam",
        displayName: "Brother Cadoc",
        concept: "Wandering monk searching for holy places in untamed wilderness.",
        pronouns: "he/him",
        drives: ["Find divine grace in pagan lands.", "Keep the party alive."],
        createdAt: now,
      },
    },
    {
      id: "morwen",
      profile: {
        player: "did:example:jules",
        displayName: "Morwen",
        concept: "Scout of the northern marches who knows the old woods.",
        pronouns: "they/them",
        drives: ["Survive the coming winter.", "Uncover the secret of Castle Hautdesert."],
        createdAt: now,
      },
    },
  ];

  for (const { id, profile } of characterProfiles) {
    await store.putCharacter(id, profile);
    const seat: CampaignSeat = {
      campaign: `at://${campaignId}`,
      character: `at://${id}`,
      traits: [
        { name: "Courteous", value: "Courteous to a fault", confidence: 90 },
        { name: "Brave", value: "Stands firm before danger", confidence: 80 },
      ],
      sourceReplies: [],
      startingLevel: 1,
      startingItems: [],
      advancements: [],
      createdAt: now,
    };
    await store.putSeat(campaignId, id, seat);
  }
}

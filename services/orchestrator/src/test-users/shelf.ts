import type { D1Database } from "../adapters/d1/d1.js";
import { D1_SCHEMA, migrateD1, parseJson } from "../adapters/d1/d1.js";
import { audioUrlForKey } from "../adapters/r2-audio-storage.js";
import type { AudioStorage } from "../ports/audio-storage.js";

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS test_things (
    kind TEXT NOT NULL,
    key TEXT NOT NULL,
    data TEXT NOT NULL,
    PRIMARY KEY (kind, key)
  )`,
  `CREATE TABLE IF NOT EXISTS test_sounds (
    key TEXT NOT NULL,
    part INTEGER NOT NULL,
    type TEXT NOT NULL,
    bytes BLOB NOT NULL,
    PRIMARY KEY (key, part)
  )`,
];

/** A row holds at most 2 MB, and a recording can be 5. */
const PART_BYTES = 1024 * 1024;

/** What the stand-ins remember, in the same database as everything else, so it outlives a restart where that does. */
export class Shelf implements AudioStorage {
  constructor(private readonly db: D1Database) {}

  async ready(): Promise<void> {
    await migrateD1(this.db);
    await this.db.batch(SCHEMA.map((sql) => this.db.prepare(sql)));
  }

  /** Forget everything, Bardcast's own tables included. */
  async clear(): Promise<void> {
    const tables = [...D1_SCHEMA, ...SCHEMA].flatMap((sql) => /CREATE TABLE IF NOT EXISTS (\w+)/.exec(sql)?.[1] ?? []);
    // Newest first: an invite points at its campaign.
    await this.db.batch(tables.reverse().map((table) => this.db.prepare(`DELETE FROM ${table}`)));
  }

  async set(kind: string, key: string, value: unknown): Promise<void> {
    await this.db
      .prepare("INSERT INTO test_things (kind, key, data) VALUES (?1, ?2, ?3) ON CONFLICT (kind, key) DO UPDATE SET data = ?3")
      .bind(kind, key, JSON.stringify(value))
      .run();
  }

  async find<T>(kind: string, key: string): Promise<T | null> {
    return parseJson<T>((await this.db.prepare("SELECT data FROM test_things WHERE kind = ?1 AND key = ?2").bind(kind, key).first<{ data: string }>())?.data);
  }

  async all<T>(kind: string): Promise<T[]> {
    const { results } = await this.db.prepare("SELECT data FROM test_things WHERE kind = ?1 ORDER BY key").bind(kind).all<{ data: string }>();
    return results.map((r) => JSON.parse(r.data) as T);
  }

  async remove(kind: string, key: string): Promise<void> {
    await this.db.prepare("DELETE FROM test_things WHERE kind = ?1 AND key = ?2").bind(kind, key).run();
  }

  /** Whatever kind of thing it is. */
  async removeKey(key: string): Promise<void> {
    await this.db.prepare("DELETE FROM test_things WHERE key = ?1").bind(key).run();
  }

  async put(key: string, data: Uint8Array, contentType: string): Promise<void> {
    const insert = "INSERT INTO test_sounds (key, part, type, bytes) VALUES (?1, ?2, ?3, ?4)";
    const parts = Array.from({ length: Math.max(1, Math.ceil(data.length / PART_BYTES)) }, (_, i) => data.slice(i * PART_BYTES, (i + 1) * PART_BYTES));
    await this.db.batch([
      this.db.prepare("DELETE FROM test_sounds WHERE key = ?1").bind(key),
      ...parts.map((bytes, i) => this.db.prepare(insert).bind(key, i, contentType, bytes)),
    ]);
  }

  async delete(keys: string[]): Promise<void> {
    for (const key of keys) await this.discard(key);
  }

  async discard(key: string): Promise<void> {
    await this.db.prepare("DELETE FROM test_sounds WHERE key = ?1").bind(key).run();
  }

  async get(key: string): Promise<{ body: Uint8Array<ArrayBuffer>; contentType: string } | null> {
    const { results } = await this.db.prepare("SELECT type, bytes FROM test_sounds WHERE key = ?1 ORDER BY part").bind(key).all<{ type: string; bytes: Uint8Array | ArrayBuffer }>();
    if (!results[0]) return null;
    const parts = results.map((r) => new Uint8Array(r.bytes));
    const body = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    parts.reduce((at, p) => (body.set(p, at), at + p.length), 0);
    return { body, contentType: results[0].type };
  }

  urlFor(key: string): string {
    return audioUrlForKey(key);
  }
}

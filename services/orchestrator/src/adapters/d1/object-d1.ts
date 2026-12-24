import type { D1Database, D1PreparedStatement } from "./d1.js";

/** The bit of a Durable Object's SQLite this uses. */
interface SqlStorage {
  exec(query: string, ...values: unknown[]): { toArray(): Array<Record<string, unknown>> };
}

/** What a Durable Object is made with, as far as this goes. */
export interface ObjectState {
  storage: { sql: SqlStorage; transactionSync<T>(work: () => T): T };
}

/** A Durable Object's SQLite, spoken to as D1. */
export function objectD1(storage: ObjectState["storage"]): D1Database {
  interface Bound extends D1PreparedStatement {
    now(): Array<Record<string, unknown>>;
  }
  const prepare = (query: string, values: unknown[] = []): Bound => {
    const now = () => storage.sql.exec(query, ...values).toArray();
    return {
      now,
      bind: (...next) => prepare(query, next),
      first: async <T>() => (now()[0] as T | undefined) ?? null,
      all: async <T>() => ({ results: now() as T[] }),
      run: async () => now(),
    };
  };
  return { prepare: (query) => prepare(query), batch: async (statements) => storage.transactionSync(() => statements.map((s) => (s as Bound).now())) };
}

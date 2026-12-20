/**
 * A small D1 stand-in for tests, backed by Node's built-in SQLite (node:sqlite),
 * so the real migration SQL and real queries run against real SQLite.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

type Param = string | number | null;

class FakeStatement {
  constructor(
    private readonly db: DatabaseSync,
    readonly sql: string,
    readonly params: Param[] = [],
  ) {}

  bind(...params: Param[]): FakeStatement {
    return new FakeStatement(this.db, this.sql, params);
  }

  private stmt() {
    return this.db.prepare(this.sql);
  }

  async first<T>(column?: string): Promise<T | null> {
    const row = this.stmt().get(...this.params) as Record<string, unknown> | undefined;
    if (!row) return null;
    return (column ? row[column] : { ...row }) as T;
  }

  async all<T>(): Promise<{ results: T[]; success: true; meta: object }> {
    const rows = this.stmt().all(...this.params) as Record<string, unknown>[];
    return { results: rows.map((r) => ({ ...r })) as T[], success: true, meta: {} };
  }

  async run(): Promise<{ success: true; meta: { changes: number } }> {
    const info = this.stmt().run(...this.params);
    return { success: true, meta: { changes: Number(info.changes) } };
  }

  runSync(): number {
    return Number(this.stmt().run(...this.params).changes);
  }
}

export class FakeD1 {
  readonly sqlite = new DatabaseSync(":memory:");

  prepare(sql: string): FakeStatement {
    return new FakeStatement(this.sqlite, sql);
  }

  async batch(statements: FakeStatement[]): Promise<unknown[]> {
    this.sqlite.exec("BEGIN");
    try {
      const results = statements.map((s) => ({ success: true, meta: { changes: s.runSync() } }));
      this.sqlite.exec("COMMIT");
      return results;
    } catch (err) {
      this.sqlite.exec("ROLLBACK");
      throw err;
    }
  }

  async exec(sql: string): Promise<void> {
    this.sqlite.exec(sql);
  }

  /** Rows of a table, for assertions. */
  rows<T = Record<string, unknown>>(sql: string, ...params: Param[]): T[] {
    return (this.sqlite.prepare(sql).all(...params) as Record<string, unknown>[]).map((r) => ({ ...r })) as T[];
  }
}

export function migratedDb(): FakeD1 {
  const db = new FakeD1();
  const dir = join(import.meta.dirname, "..", "..", "migrations");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    db.sqlite.exec(readFileSync(join(dir, file), "utf8"));
  }
  return db;
}

/** Cast for passing the fake where the Worker code expects a D1Database. */
export function asD1(db: FakeD1): D1Database {
  return db as unknown as D1Database;
}

export class FakeR2 {
  readonly objects = new Map<string, Uint8Array>();

  async put(key: string, value: ArrayBuffer): Promise<void> {
    this.objects.set(key, new Uint8Array(value));
  }

  async get(key: string): Promise<{ body: ReadableStream } | null> {
    const bytes = this.objects.get(key);
    if (!bytes) return null;
    return { body: new Response(bytes).body as ReadableStream };
  }
}

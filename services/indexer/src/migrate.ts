/**
 * Apply migrations/*.sql in order, once each (tracked in schema_migrations).
 *   DATABASE_URL=… bun run migrate
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface Exec {
  query(sql: string, params?: unknown[]): Promise<{ rows: any[] }>;
  exec?(sql: string): Promise<unknown>;
}

export const MIGRATIONS_DIR = join(import.meta.dir, "..", "migrations");

export async function migrate(db: Exec, dir = MIGRATIONS_DIR, log: (s: string) => void = console.log) {
  await db.query(`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`);
  const done = new Set((await db.query(`select name from schema_migrations`)).rows.map((r) => r.name));
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  const applied: string[] = [];
  for (const f of files) {
    if (done.has(f)) continue;
    const sql = readFileSync(join(dir, f), "utf8");
    // multi-statement files: pg's simple query protocol (no params) runs them all
    await (db.exec ? db.exec(sql) : db.query(sql));
    await db.query(`insert into schema_migrations(name) values ($1)`, [f]);
    applied.push(f);
    log(`applied ${f}`);
  }
  if (!applied.length) log("database is up to date");
  return applied;
}

if (import.meta.main) {
  const { db } = await import("./db");
  await migrate(db);
  await db.end();
}

import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import fs from "node:fs";
import path from "node:path";
import * as schema from "./schema";

export type Db = BetterSQLite3Database<typeof schema>;

const MIGRATIONS_DIR = path.join(process.cwd(), "drizzle");

/** Where the app's database lives: $DATABASE_PATH, or data/job-hunt.db. */
export function databasePath(): string {
  return process.env.DATABASE_PATH ?? path.join(process.cwd(), "data", "job-hunt.db");
}

/** Open a SQLite database (file path or ":memory:") and bring its schema up to date. */
export function openDb(file: string): Db {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const sqlite = new Database(file);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: MIGRATIONS_DIR });
  return db;
}

const globalForDb = globalThis as unknown as { jobHuntDb?: Db };

/** The app's shared database, at `databasePath()`. */
export function getDb(): Db {
  globalForDb.jobHuntDb ??= openDb(databasePath());
  return globalForDb.jobHuntDb;
}

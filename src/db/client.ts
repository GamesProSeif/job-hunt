import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import fs from "node:fs";
import path from "node:path";
import { appPaths } from "@/platform/paths";
import * as schema from "./schema";

export type Db = BetterSQLite3Database<typeof schema>;

/** The SQLite connection under `db`, for what Drizzle does not cover (backups, attaching another database). */
export function sqliteOf(db: Db): Database.Database {
  return (db as unknown as { $client: Database.Database }).$client;
}

/** Where the app's database lives: $DATABASE_PATH, else data/job-hunt.db, or the app-data folder in the Electron app. */
export function databasePath(): string {
  return appPaths().databaseFile;
}

/** Open a SQLite database (file path or ":memory:") and bring its schema up to date. */
export function openDb(file: string): Db {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const sqlite = new Database(file);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: appPaths().migrationsDir });
  return db;
}

const globalForDb = globalThis as unknown as { jobHuntDb?: Db };

/** The app's shared database, at `databasePath()`. */
export function getDb(): Db {
  globalForDb.jobHuntDb ??= openDb(databasePath());
  return globalForDb.jobHuntDb;
}

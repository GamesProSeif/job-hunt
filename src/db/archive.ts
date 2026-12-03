import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import JSZip from "jszip";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { AppPaths } from "@/platform/paths";
import { listRunsWithStatus, sweepInterruptedRuns } from "@/runs/store";
import { SWEPT_STATUSES } from "@/runs/types";
import { sqliteOf, type Db } from "./client";

/**
 * The user's data as one archive file, to move it to another machine: a zip of a manifest and a consistent copy of
 * the database made with SQLite's backup API. The app stores no generated files (PDFs are rendered on demand), so the
 * database is all there is; the Claude token is left out, being encrypted for this Windows user only.
 */

const MANIFEST = "manifest.json";
const DATABASE = "job-hunt.db";
const FORMAT = "job-hunt-data";
const FORMAT_VERSION = 1;

type Manifest = { format: typeof FORMAT; formatVersion: number; appVersion: string; schemaVersion: number; exportedAt: string };

/** What an archive holds, shown before the user confirms an import. */
export type ArchivePreview = {
  exportedAt: string;
  appVersion: string;
  /** How many migrations its database has had. */
  schemaVersion: number;
  counts: { cvVersions: number; applications: number };
};

type ArchivePaths = Pick<AppPaths, "tmpDir" | "migrationsDir">;

/** The file is not an archive this app made, or is damaged. `message` says so plainly. */
export class InvalidArchiveError extends Error {
  constructor(message = "This file is not a Job Hunt data export, or it is damaged.") {
    super(message);
    this.name = "InvalidArchiveError";
  }
}

/** The archive was made by a newer version of the app, whose data this one cannot read. */
export class NewerArchiveError extends Error {
  constructor(readonly appVersion?: string) {
    super(`This export was made by a newer version of Job Hunt${appVersion ? ` (${appVersion})` : ""}. Update the app, then import it again.`);
    this.name = "NewerArchiveError";
  }
}

/** An agent run is queued, running or waiting: it works on the data an import would replace. */
export class RunsActiveError extends Error {
  constructor() {
    super("An agent run is queued, running or waiting. Wait for it to finish, or cancel it on the Runs page, then import again.");
    this.name = "RunsActiveError";
  }
}

/** The schema version this app's migrations bring a database to: how many there are. */
export function schemaVersionOf(migrationsDir: string): number {
  const journal = JSON.parse(fs.readFileSync(path.join(migrationsDir, "meta", "_journal.json"), "utf8")) as { entries: unknown[] };
  return journal.entries.length;
}

function migrationsApplied(sqlite: Database.Database): number {
  const table = sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'").get();
  return table ? (sqlite.prepare("SELECT count(*) AS n FROM __drizzle_migrations").get() as { n: number }).n : 0;
}

/** A path for a throwaway file in `tmpDir`; `withFile` gets it, and it is removed (with SQLite's side files) afterwards. */
async function withTmpFile<T>(tmpDir: string, withFile: (file: string) => Promise<T> | T): Promise<T> {
  fs.mkdirSync(tmpDir, { recursive: true });
  const file = path.join(tmpDir, `data-${randomUUID()}.db`);
  try {
    return await withFile(file);
  } finally {
    for (const suffix of ["", "-wal", "-shm", "-journal"]) fs.rmSync(file + suffix, { force: true });
  }
}

/** Build an archive of everything in `db`, the app's live database. Makes no network request. */
export async function exportData(db: Db, paths: Pick<AppPaths, "tmpDir">, { appVersion, now = new Date() }: { appVersion: string; now?: Date }): Promise<Uint8Array> {
  return withTmpFile(paths.tmpDir, async (file) => {
    await sqliteOf(db).backup(file);
    const copy = new Database(file);
    let schemaVersion: number;
    try {
      // A single file, with nothing left in a write-ahead log beside it.
      copy.pragma("journal_mode = DELETE");
      schemaVersion = migrationsApplied(copy);
    } finally {
      copy.close();
    }
    const manifest: Manifest = { format: FORMAT, formatVersion: FORMAT_VERSION, appVersion, schemaVersion, exportedAt: now.toISOString() };
    const zip = new JSZip();
    zip.file(MANIFEST, JSON.stringify(manifest, null, 2));
    zip.file(DATABASE, fs.readFileSync(file));
    return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
  });
}

/** The archive's manifest and database, checked to be from this app and not from a newer version of it. */
async function openArchive(archive: Uint8Array, paths: ArchivePaths): Promise<{ manifest: Manifest; database: Uint8Array }> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(archive);
  } catch {
    throw new InvalidArchiveError();
  }
  const manifestFile = zip.file(MANIFEST);
  const databaseFile = zip.file(DATABASE);
  if (!manifestFile || !databaseFile) throw new InvalidArchiveError();
  let manifest: Manifest;
  try {
    manifest = JSON.parse(await manifestFile.async("string"));
  } catch {
    throw new InvalidArchiveError();
  }
  if (manifest?.format !== FORMAT || typeof manifest.schemaVersion !== "number" || typeof manifest.exportedAt !== "string") throw new InvalidArchiveError();
  if (manifest.formatVersion > FORMAT_VERSION || manifest.schemaVersion > schemaVersionOf(paths.migrationsDir)) throw new NewerArchiveError(String(manifest.appVersion));
  return { manifest, database: await databaseFile.async("uint8array") };
}

/** Open the archive's database, written to `file`, as SQLite; throws `InvalidArchiveError` if it is not a sound one. */
function openArchiveDatabase(file: string, database: Uint8Array, paths: ArchivePaths): Database.Database {
  fs.writeFileSync(file, database);
  let sqlite: Database.Database | undefined;
  try {
    sqlite = new Database(file);
    const integrity = sqlite.pragma("integrity_check", { simple: true });
    if (integrity !== "ok") throw new InvalidArchiveError();
  } catch (error) {
    sqlite?.close();
    throw error instanceof InvalidArchiveError ? error : new InvalidArchiveError();
  }
  // The manifest could be edited; the database's own record of its migrations is what counts.
  if (migrationsApplied(sqlite) > schemaVersionOf(paths.migrationsDir)) {
    sqlite.close();
    throw new NewerArchiveError();
  }
  return sqlite;
}

/**
 * What `archive` holds, for the user to confirm before importing it. Throws `InvalidArchiveError` or
 * `NewerArchiveError`. Changes nothing.
 */
export async function readArchive(archive: Uint8Array, paths: ArchivePaths): Promise<ArchivePreview> {
  const { manifest, database } = await openArchive(archive, paths);
  return withTmpFile(paths.tmpDir, (file) => {
    const sqlite = openArchiveDatabase(file, database, paths);
    try {
      const count = (table: string) => (sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
      return {
        exportedAt: manifest.exportedAt,
        appVersion: manifest.appVersion,
        schemaVersion: manifest.schemaVersion,
        counts: { cvVersions: count("cv_versions"), applications: count("applications") },
      };
    } catch {
      throw new InvalidArchiveError();
    } finally {
      sqlite.close();
    }
  });
}

const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;

function tablesOf(sqlite: Database.Database, schema: string): Map<string, string[]> {
  const names = sqlite
    .prepare(`SELECT name FROM ${schema}.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '__drizzle%' ORDER BY name`)
    .pluck()
    .all() as string[];
  return new Map(
    names.map((name) => {
      const columns = sqlite.prepare(`PRAGMA ${schema}.table_info(${quote(name)})`).all() as { name: string }[];
      return [name, columns.map((column) => column.name).sort()];
    }),
  );
}

/**
 * Replace everything in `db` with the data in `archive`. An archive from an older version is first brought up to
 * date with this app's migrations. The data is swapped in one transaction: if anything fails (an invalid or newer
 * archive throws `InvalidArchiveError` or `NewerArchiveError`), `db` is left as it was. Runs the archive caught
 * active become interrupted, as at start-up. Throws `RunsActiveError`, changing nothing, while a run is queued, running
 * or waiting here; checked right before the swap, with nothing awaited in between. Makes no network request.
 */
export async function importData(db: Db, archive: Uint8Array, paths: ArchivePaths): Promise<void> {
  const { database } = await openArchive(archive, paths);
  await withTmpFile(paths.tmpDir, (file) => {
    const imported = openArchiveDatabase(file, database, paths);
    try {
      migrate(drizzle(imported), { migrationsFolder: paths.migrationsDir });
    } catch {
      throw new InvalidArchiveError();
    } finally {
      imported.close();
    }

    if (listRunsWithStatus(db, ...SWEPT_STATUSES).length > 0) throw new RunsActiveError();
    const sqlite = sqliteOf(db);
    sqlite.prepare("ATTACH DATABASE ? AS imported").run(file);
    // Foreign keys are checked once every table is in, since tables are copied in no particular order.
    sqlite.pragma("foreign_keys = OFF");
    try {
      const target = tablesOf(sqlite, "main");
      const source = tablesOf(sqlite, "imported");
      if (target.size !== source.size || [...target].some(([name, columns]) => source.get(name)?.join() !== columns.join())) throw new InvalidArchiveError();
      sqlite.transaction(() => {
        for (const [name, columns] of target) {
          const list = columns.map(quote).join(", ");
          sqlite.prepare(`DELETE FROM main.${quote(name)}`).run();
          sqlite.prepare(`INSERT INTO main.${quote(name)} (${list}) SELECT ${list} FROM imported.${quote(name)}`).run();
        }
        // Keep numbering new rows after the ones the archive's install had deleted, as it would have.
        if (sqlite.prepare("SELECT 1 FROM imported.sqlite_master WHERE name = 'sqlite_sequence'").get()) {
          sqlite.prepare("DELETE FROM main.sqlite_sequence").run();
          sqlite.prepare("INSERT INTO main.sqlite_sequence (name, seq) SELECT name, seq FROM imported.sqlite_sequence").run();
        }
        if ((sqlite.pragma("main.foreign_key_check") as unknown[]).length > 0) throw new InvalidArchiveError();
      })();
    } finally {
      sqlite.pragma("foreign_keys = ON");
      sqlite.prepare("DETACH DATABASE imported").run();
    }
  });
  sweepInterruptedRuns(db);
}

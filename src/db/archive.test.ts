import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import JSZip from "jszip";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApplication } from "@/applications/applications";
import { recordStatusChange } from "@/applications/pipeline";
import { saveCoverLetter } from "@/cover-letters/cover-letters";
import { setMasterProfile } from "@/cv/master-profile";
import { createSampleCvVersion, sampleCv } from "@/cv/test-fixtures";
import { listCvVersions } from "@/cv/versions";
import { createRun, getRun, updateRun } from "@/runs/store";
import { isSetupFinished } from "@/setup/setup-state";
import { exportData, importData, InvalidArchiveError, NewerArchiveError, readArchive, RunsActiveError, schemaVersionOf } from "./archive";
import { exportBackup } from "./backup";
import { openDb, sqliteOf, type Db } from "./client";

const MIGRATIONS = path.join(process.cwd(), "drizzle");
let dir: string;
let paths: { tmpDir: string; migrationsDir: string };
const opened: Db[] = [];

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "job-hunt-archive-"));
  paths = { tmpDir: path.join(dir, "tmp"), migrationsDir: MIGRATIONS };
});
afterEach(() => {
  for (const db of opened.splice(0)) sqliteOf(db).close();
  fs.rmSync(dir, { recursive: true, force: true });
});

/** A fresh install with its own database file, as with another DATABASE_PATH. */
function install(name: string): Db {
  const db = openDb(path.join(dir, name, "job-hunt.db"));
  opened.push(db);
  return db;
}

/** An install with a bit of everything in it. */
function filledInstall(name = "source"): Db {
  const db = install(name);
  setMasterProfile(db, sampleCv);
  createSampleCvVersion(db);
  const { id } = createApplication(db, { company: "Acme", position: "AI Engineer", channel: "Wellfound", appliedOn: "2026-11-02", cvVersionId: 1 });
  recordStatusChange(db, id, { status: "screening", changedOn: "2026-11-10", note: "Call booked" });
  saveCoverLetter(db, id, { recipient: { company: "Acme" }, greeting: "Dear team,", paragraphs: ["Hello."], signOff: "Best," });
  const run = createRun(db, { kind: "tailoring", status: "running", input: { applicationId: id }, now: new Date("2026-11-03T09:00:00Z") });
  updateRun(db, run.id, { status: "succeeded", finishedAt: new Date("2026-11-03T09:05:00Z") });
  return db;
}

const rowsOf = (db: Db) => exportBackup(db).tables;
const exportOf = (db: Db) => exportData(db, paths, { appVersion: "1.2.3", now: new Date("2026-12-04T10:00:00Z") });

async function rezip(archive: Uint8Array, change: (zip: JSZip) => Promise<void> | void): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(archive);
  await change(zip);
  return zip.generateAsync({ type: "uint8array" });
}

describe("exporting and importing the user's data", () => {
  it("gives an empty install the same data: every table's rows equal", async () => {
    const source = filledInstall();
    const target = install("target");

    await importData(target, await exportOf(source), paths);

    expect(rowsOf(target)).toEqual(rowsOf(source));
  });

  it("replaces what the install held completely, rather than merging", async () => {
    const source = filledInstall();
    const target = install("target");
    createSampleCvVersion(target);
    createSampleCvVersion(target);
    createApplication(target, { company: "Initech", position: "Engineer", channel: "LinkedIn", appliedOn: "2026-10-01", cvVersionId: 2 });

    await importData(target, await exportOf(source), paths);

    expect(rowsOf(target)).toEqual(rowsOf(source));
    expect(rowsOf(target).applications).toEqual([expect.objectContaining({ company: "Acme" })]);
  });

  it("shows what an archive holds before anything is replaced", async () => {
    const archive = await exportOf(filledInstall());

    expect(await readArchive(archive, paths)).toEqual({
      exportedAt: "2026-12-04T10:00:00.000Z",
      appVersion: "1.2.3",
      schemaVersion: schemaVersionOf(MIGRATIONS),
      counts: { cvVersions: 1, applications: 1 },
    });
  });

  it("refuses an archive from a newer version of the app, and changes nothing", async () => {
    const target = filledInstall("target");
    const before = rowsOf(target);
    const newer = await rezip(await exportOf(install("source")), async (zip) => {
      const manifest = JSON.parse(await zip.file("manifest.json")!.async("string"));
      zip.file("manifest.json", JSON.stringify({ ...manifest, schemaVersion: manifest.schemaVersion + 1, appVersion: "9.0.0" }));
    });

    await expect(readArchive(newer, paths)).rejects.toThrow(NewerArchiveError);
    await expect(importData(target, newer, paths)).rejects.toThrow(/newer version of Job Hunt \(9\.0\.0\)/);
    expect(rowsOf(target)).toEqual(before);
  });

  it.each([
    ["a file that is not an archive", async () => new TextEncoder().encode("not a zip")],
    ["a zip without a manifest", async () => rezip(await exportOf(install("source")), (zip) => void zip.remove("manifest.json"))],
    ["a zip without the database", async () => rezip(await exportOf(install("source")), (zip) => void zip.remove("job-hunt.db"))],
    ["a database that is not SQLite", async () => rezip(await exportOf(install("source")), (zip) => void zip.file("job-hunt.db", "garbage"))],
  ])("refuses %s with a plain message, and changes nothing", async (_name, make) => {
    const target = filledInstall("target");
    const before = rowsOf(target);
    const archive = await make();

    await expect(importData(target, archive, paths)).rejects.toThrow(InvalidArchiveError);
    expect(rowsOf(target)).toEqual(before);
  });

  it("leaves the current data untouched when the import fails part way", async () => {
    const target = filledInstall("target");
    const before = rowsOf(target);
    const source = install("source");
    // Rows that break a foreign key are only found once they have been copied in.
    sqliteOf(source).pragma("foreign_keys = OFF");
    sqliteOf(source).prepare("INSERT INTO application_status_changes (application_id, status, changed_on) VALUES (99, 'screening', '2026-11-10')").run();

    await expect(importData(target, await exportOf(source), paths)).rejects.toThrow(InvalidArchiveError);
    expect(rowsOf(target)).toEqual(before);
  });

  it("brings an archive from an older version up to date, so its data can be used straight away", async () => {
    const olderFile = path.join(dir, "older", "job-hunt.db");
    fs.mkdirSync(path.dirname(olderFile), { recursive: true });
    const olderMigrations = migrationsBefore("0006_setup_finished");
    const sqlite = new Database(olderFile);
    const older = drizzle(sqlite) as unknown as Db;
    migrate(older, { migrationsFolder: olderMigrations });
    const cv = JSON.stringify({ ...sampleCv, sections: [] });
    sqlite.prepare("INSERT INTO cv_versions (name, cv, created_at, updated_at) VALUES ('Old CV', ?, 1700000000, 1700000000)").run(cv);
    const archive = await exportData(older, paths, { appVersion: "0.0.9" });
    sqlite.close();
    const target = install("target");

    expect((await readArchive(archive, paths)).schemaVersion).toBe(schemaVersionOf(olderMigrations));
    await importData(target, archive, paths);

    expect(listCvVersions(target).map((version) => version.name)).toEqual(["Old CV"]);
    expect(isSetupFinished(target)).toBe(false);
  });

  it("marks runs the archive caught active as interrupted, since nothing is running them here", async () => {
    const source = install("source");
    const { id } = createRun(source, { kind: "tailoring", status: "running", input: {} });
    const target = install("target");

    await importData(target, await exportOf(source), paths);

    expect(getRun(target, id)?.status).toBe("interrupted");
  });

  it("refuses while a run is queued, running or waiting here, since it works on the data being replaced", async () => {
    const archive = await exportOf(filledInstall());
    const target = install("target");
    createRun(target, { kind: "tailoring", status: "queued" });
    const before = rowsOf(target);

    await expect(importData(target, archive, paths)).rejects.toThrow(RunsActiveError);
    expect(rowsOf(target)).toEqual(before);
  });

  it("makes no network request, and leaves no files behind", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const source = filledInstall();
    const target = install("target");

    const archive = await exportOf(source);
    await readArchive(archive, paths);
    await importData(target, archive, paths);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(fs.readdirSync(paths.tmpDir)).toEqual([]);
    fetchSpy.mockRestore();
  });
});

/** A copy of the migrations folder up to (not including) `until`, as an older version of the app shipped it. */
function migrationsBefore(until: string): string {
  const older = path.join(dir, "older-migrations");
  fs.mkdirSync(path.join(older, "meta"), { recursive: true });
  const journal = JSON.parse(fs.readFileSync(path.join(MIGRATIONS, "meta", "_journal.json"), "utf8"));
  journal.entries = journal.entries.slice(0, journal.entries.findIndex((entry: { tag: string }) => entry.tag === until));
  fs.writeFileSync(path.join(older, "meta", "_journal.json"), JSON.stringify(journal));
  for (const { tag } of journal.entries) fs.copyFileSync(path.join(MIGRATIONS, `${tag}.sql`), path.join(older, `${tag}.sql`));
  return older;
}

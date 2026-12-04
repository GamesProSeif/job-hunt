import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDb, sqliteOf, type Db } from "@/db/client";
import { setMasterProfile } from "@/cv/master-profile";
import { sampleCv } from "@/cv/test-fixtures";
import {
  finishSetup,
  firstUndoneStep,
  getSetupState,
  isSetupFinished,
  markStepDone,
  nextStep,
  isSetupStep,
  SETUP_STEPS,
} from "./setup-state";

describe("setup state", () => {
  it("is unfinished with no step done on a new install", () => {
    const db = openDb(":memory:");

    expect(isSetupFinished(db)).toBe(false);
    expect(getSetupState(db)).toEqual({ finished: false, doneSteps: [] });
    expect(firstUndoneStep(getSetupState(db))).toBe("claude");
  });

  it("resumes at the first step not yet done", () => {
    const db = openDb(":memory:");

    markStepDone(db, "claude");
    markStepDone(db, "import");
    expect(firstUndoneStep(getSetupState(db))).toBe("interview");

    // A step done out of order does not move the resume point past an earlier gap.
    markStepDone(db, "targets");
    expect(firstUndoneStep(getSetupState(db))).toBe("interview");
  });

  it("marking a step done twice keeps one entry, in step order", () => {
    const db = openDb(":memory:");

    markStepDone(db, "import");
    markStepDone(db, "claude");
    markStepDone(db, "claude");

    expect(getSetupState(db).doneSteps).toEqual(["claude", "import"]);
  });

  it("is finished only once finishSetup is called, not worked out from the data", () => {
    const db = openDb(":memory:");
    for (const step of SETUP_STEPS) markStepDone(db, step);
    setMasterProfile(db, sampleCv);
    expect(isSetupFinished(db)).toBe(false);

    finishSetup(db);

    expect(isSetupFinished(db)).toBe(true);
  });

  it("steps follow one another, the last one has no next", () => {
    expect(nextStep("claude")).toBe("import");
    expect(nextStep("targets")).toBe("cv");
    expect(nextStep("cv")).toBeNull();
    expect(isSetupStep("review")).toBe(true);
    expect(isSetupStep("nope")).toBe(false);
  });
});

describe("the setup finished migration", () => {
  let dir: string;
  let opened: Db[] = [];
  afterEach(() => {
    // Close every database first: Windows will not delete a file that is still open.
    for (const db of opened) sqliteOf(db).close();
    opened = [];
    fs.rmSync(dir, { recursive: true, force: true });
  });

  /** `openDb`, closed again after the test. */
  function open(file: string): Db {
    const db = openDb(file);
    opened.push(db);
    return db;
  }

  /** A database as the app left it before the setup wizard (migrated up to the one before `setup_finished`). */
  function databaseBeforeSetup(): { file: string; sqlite: Database.Database } {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "job-hunt-setup-migration-"));
    const migrations = path.join(process.cwd(), "drizzle");
    const older = path.join(dir, "migrations");
    fs.mkdirSync(path.join(older, "meta"), { recursive: true });
    const journal = JSON.parse(fs.readFileSync(path.join(migrations, "meta", "_journal.json"), "utf8"));
    journal.entries = journal.entries.slice(0, journal.entries.findIndex((entry: { tag: string }) => entry.tag === "0006_setup_finished"));
    fs.writeFileSync(path.join(older, "meta", "_journal.json"), JSON.stringify(journal));
    for (const { tag } of journal.entries) fs.copyFileSync(path.join(migrations, `${tag}.sql`), path.join(older, `${tag}.sql`));
    const file = path.join(dir, "job-hunt.db");
    const sqlite = new Database(file);
    migrate(drizzle(sqlite), { migrationsFolder: older });
    return { file, sqlite };
  }

  it("marks an install that already has a master profile as finished", () => {
    const { file, sqlite } = databaseBeforeSetup();
    sqlite.exec(`INSERT INTO master_profile (id, cv) VALUES (1, '${JSON.stringify(sampleCv).replace(/'/g, "''")}')`);
    sqlite.close();

    expect(isSetupFinished(open(file))).toBe(true);
  });

  it("leaves an install with no master profile unfinished", () => {
    const { file, sqlite } = databaseBeforeSetup();
    sqlite.close();

    expect(isSetupFinished(open(file))).toBe(false);
  });
});

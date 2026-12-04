import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { getSearchPreferences, DEFAULT_SEARCH_PREFERENCES } from "@/leads/preferences";
import { getLatestLeadsRun, listLeads } from "@/leads/runs";
import { listRunEvents } from "@/runs/events";
import { getRun } from "@/runs/store";
import { openDb, sqliteOf, type Db } from "./client";

const MIGRATIONS = path.join(process.cwd(), "drizzle");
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

/** A database migrated up to (not including) the migration `until`, as an older version of the app left it. */
function databaseBefore(until: string): string {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "job-hunt-migrations-"));
  const older = path.join(dir, "migrations");
  fs.mkdirSync(path.join(older, "meta"), { recursive: true });
  const journal = JSON.parse(fs.readFileSync(path.join(MIGRATIONS, "meta", "_journal.json"), "utf8"));
  const stop = journal.entries.findIndex((entry: { tag: string }) => entry.tag === until);
  journal.entries = journal.entries.slice(0, stop);
  fs.writeFileSync(path.join(older, "meta", "_journal.json"), JSON.stringify(journal));
  for (const { tag } of journal.entries) fs.copyFileSync(path.join(MIGRATIONS, `${tag}.sql`), path.join(older, `${tag}.sql`));
  const file = path.join(dir, "job-hunt.db");
  const sqlite = new Database(file);
  migrate(drizzle(sqlite), { migrationsFolder: older });
  sqlite.close();
  return file;
}

describe("the location targets migration", () => {
  it("wipes the leads, lead runs and search preferences, and the app starts from the defaults", () => {
    const file = databaseBefore("0002_location_targets");
    const sqlite = new Database(file);
    sqlite.exec(`
      INSERT INTO lead_runs (id, status, started_at) VALUES (1, 'succeeded', 1700000000);
      INSERT INTO leads (company, role, posting_url, remote_scope, fit_score, rationale, source, url_key, company_role_key, first_run_id, last_run_id)
        VALUES ('Acme', 'AI Engineer', 'https://acme.example/1', 'EMEA', 80, 'Fits', 'Wellfound', 'acme.example/1', 'acme|ai engineer', 1, 1);
      INSERT INTO search_preferences (id, target_roles, remote_scopes, timezone, min_salary_usd, excluded_companies)
        VALUES (1, '["AI Engineer"]', '["emea"]', 'Europe/London', 60000, '[]');
    `);
    sqlite.close();

    const db = open(file);

    expect(listLeads(db)).toEqual([]);
    expect(getLatestLeadsRun(db)).toBeUndefined();
    expect(getSearchPreferences(db)).toEqual(DEFAULT_SEARCH_PREFERENCES);
  });
});

describe("the agent runs migration", () => {
  const insertLeadRuns = (sqlite: Database.Database) =>
    sqlite.exec(`
      INSERT INTO lead_runs (id, status, started_at, finished_at, error, leads_found, leads_added, dropped_leads, progress) VALUES
        (1, 'succeeded', 1700000000, 1700000300, NULL, 5, 3, '[{"index":2,"label":"Acme: AI","reasons":["No"]}]', '{"steps":["a"],"done":[0],"searches":1,"pagesRead":0,"current":null,"finishing":true}'),
        (2, 'failed', 1700001000, 1700001100, 'Web search is unavailable', 0, 0, '[]', NULL),
        (3, 'running', 1700002000, NULL, NULL, 0, 0, '[]', NULL);
      INSERT INTO leads (company, role, posting_url, location, work_mode, matched_target, fit_score, rationale, source, url_key, company_role_key, first_run_id, last_run_id)
        VALUES ('Acme', 'AI Engineer', 'https://acme.example/1', 'Remote', 'remote', 'Remote', 80, 'Fits', 'Wellfound', 'acme.example/1', 'acme|ai engineer', 1, 2);
    `);

  function migratedDatabase(): { db: Db; raw: Database.Database } {
    const file = databaseBefore("0003_agent_runs");
    const sqlite = new Database(file);
    insertLeadRuns(sqlite);
    sqlite.close();
    const db = open(file);
    return { db, raw: (db as unknown as { $client: Database.Database }).$client };
  }

  it("moves lead runs to the runs table as lead-search runs, with their counts in the result, and keeps the leads linked", () => {
    const { db } = migratedDatabase();

    expect(getRun(db, 1)).toMatchObject({
      kind: "lead-search",
      status: "succeeded",
      startedAt: new Date(1700000000_000),
      finishedAt: new Date(1700000300_000),
      error: null,
      result: { leadsFound: 5, leadsAdded: 3, droppedLeads: [{ index: 2, label: "Acme: AI", reasons: ["No"] }] },
    });
    expect(getRun(db, 2)).toMatchObject({ kind: "lead-search", status: "failed", error: "Web search is unavailable", result: { leadsFound: 0, leadsAdded: 0, droppedLeads: [] } });
    expect(getRun(db, 3)).toMatchObject({ kind: "lead-search", status: "interrupted" });
    expect(listLeads(db)[0]).toMatchObject({ company: "Acme", firstRunId: 1, lastRunId: 2 });
    expect(listRunEvents(db, 1)).toEqual([]);
    expect(getLatestLeadsRun(db)?.id).toBe(3);
  });

  it("numbers new runs after the migrated ones, and deleting a run deletes its events and unlinks its leads", () => {
    const { db, raw } = migratedDatabase();

    const created = raw.prepare("INSERT INTO runs (kind, status) VALUES ('lead-search', 'queued') RETURNING id").get() as { id: number };
    raw.prepare("INSERT INTO run_events (run_id, seq, at, type, payload) VALUES (?, 1, 0, 'text', '{}')").run(created.id);
    raw.prepare("DELETE FROM runs WHERE id = ?").run(created.id);
    raw.prepare("DELETE FROM runs WHERE id = 1").run();

    expect(created.id).toBe(4);
    expect(raw.prepare("SELECT count(*) AS n FROM run_events").get()).toEqual({ n: 0 });
    expect(listLeads(db)[0]).toMatchObject({ firstRunId: null, lastRunId: 2 });
  });
});

describe("the CV version updated-at migration", () => {
  it("gives every version, locked ones included, its creation time as its last edit, and keeps the lock", () => {
    const file = databaseBefore("0005_cv_version_updated_at");
    const sqlite = new Database(file);
    const cv = JSON.stringify({ header: { name: "A", title: "T", email: "a@example.com" }, sections: [] });
    sqlite.exec(`
      INSERT INTO cv_versions (id, name, cv, created_at) VALUES (1, 'Locked', '${cv}', 1700000000), (2, 'Open', '${cv}', 1700000500);
      INSERT INTO locked_cv_versions (cv_version_id) VALUES (1);
    `);
    sqlite.close();

    const db = open(file);
    const raw = (db as unknown as { $client: Database.Database }).$client;

    expect(raw.prepare("SELECT id, updated_at FROM cv_versions ORDER BY id").all()).toEqual([
      { id: 1, updated_at: 1700000000 },
      { id: 2, updated_at: 1700000500 },
    ]);
    expect(() => raw.prepare("UPDATE cv_versions SET name = 'Sneaky' WHERE id = 1").run()).toThrow(/can no longer be edited/);
    expect(() => raw.prepare("UPDATE cv_versions SET name = 'Fine' WHERE id = 2").run()).not.toThrow();
  });
});

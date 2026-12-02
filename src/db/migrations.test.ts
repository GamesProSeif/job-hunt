import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { getSearchPreferences, DEFAULT_SEARCH_PREFERENCES } from "@/leads/preferences";
import { getLatestLeadsRun, listLeads } from "@/leads/runs";
import { openDb } from "./client";

const MIGRATIONS = path.join(process.cwd(), "drizzle");
let dir: string;
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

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

    const db = openDb(file);

    expect(listLeads(db)).toEqual([]);
    expect(getLatestLeadsRun(db)).toBeUndefined();
    expect(getSearchPreferences(db)).toEqual(DEFAULT_SEARCH_PREFERENCES);
  });
});

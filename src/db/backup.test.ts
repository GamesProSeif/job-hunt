import { beforeEach, describe, expect, it } from "vitest";
import { createSampleCvVersion } from "@/cv/test-fixtures";
import { sql } from "drizzle-orm";
import { openDb, type Db } from "./client";
import { createApplication } from "@/applications/applications";
import { recordStatusChange, setFollowUp } from "@/applications/pipeline";
import { saveCoverLetter } from "@/cover-letters/cover-letters";
import { exportBackup } from "./backup";

let db: Db;
beforeEach(() => {
  db = openDb(":memory:");
  createSampleCvVersion(db);
});

describe("the JSON backup", () => {
  it("holds every table in the database, so a table added later can't be left out", () => {
    const tables = db
      .all<{ name: string }>(sql`select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like '__drizzle%'`)
      .map((t) => t.name)
      .sort();

    expect(Object.keys(exportBackup(db).tables).sort()).toEqual(tables);
  });

  it("holds every row, with the pipeline and the cover letter", () => {
    const { id } = createApplication(db, { company: "Acme", position: "AI Engineer", channel: "Wellfound", appliedOn: "2026-11-02", cvVersionId: 1 });
    recordStatusChange(db, id, { status: "screening", changedOn: "2026-11-10", note: "Call booked" });
    setFollowUp(db, id, "2026-11-20");
    const letter = { recipient: { company: "Acme" }, greeting: "Dear team,", paragraphs: ["Hello."], signOff: "Best," };
    saveCoverLetter(db, id, letter);

    const backup = JSON.parse(JSON.stringify(exportBackup(db, new Date("2026-11-30T10:00:00Z"))));

    expect(backup.exportedAt).toBe("2026-11-30T10:00:00.000Z");
    expect(backup.tables.applications).toEqual([expect.objectContaining({ id, company: "Acme", status: "screening", followUpOn: "2026-11-20" })]);
    expect(backup.tables.application_status_changes).toEqual([expect.objectContaining({ applicationId: id, status: "screening", note: "Call booked" })]);
    expect(backup.tables.cover_letters).toEqual([expect.objectContaining({ applicationId: id, letter: expect.objectContaining({ greeting: "Dear team," }) })]);
    expect(backup.tables.cv_versions.length).toBeGreaterThan(0);
  });
});

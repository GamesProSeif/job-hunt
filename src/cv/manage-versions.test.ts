import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSampleCvVersion } from "@/cv/test-fixtures";
import { openDb, type Db } from "@/db/client";
import { eq } from "drizzle-orm";
import { cvVersions } from "@/db/schema";
import { createApplication } from "@/applications/applications";
import { getCvVersion, listCvVersions } from "./versions";
import {
  cvVersionOverview,
  CvVersionDetailsError,
  CvVersionInUseError,
  isCvVersionInUse,
  CvVersionNotFoundError,
  duplicateCvVersion,
  updateCvVersionContent,
  updateCvVersionDetails,
} from "./manage-versions";
import { CvValidationError } from "./versions";
import type { CvInput } from "./schema";

let db: Db;
beforeEach(() => {
  db = openDb(":memory:");
  createSampleCvVersion(db);
});

describe("duplicating a CV version", () => {
  it("creates a new version with the same CV, recording the original as its parent", () => {
    const [original] = listCvVersions(db);
    const copy = duplicateCvVersion(db, original.id);

    expect(copy.id).not.toBe(original.id);
    expect(copy).toMatchObject({ name: "Sample CV (copy)", parentId: original.id, targetRole: null });
    expect(copy.cv).toEqual(getCvVersion(db, original.id)!.cv);
    expect(listCvVersions(db)).toHaveLength(2);
  });
});

describe("the versions overview", () => {
  it("lists every version newest first, naming each one's parent", () => {
    const [base] = listCvVersions(db);
    const copy = duplicateCvVersion(db, base.id);
    const tailored = duplicateCvVersion(db, copy.id);
    updateCvVersionDetails(db, tailored.id, { name: "CV 4.1 - Acme", targetRole: "AI Engineer" });

    const overview = cvVersionOverview(db);

    expect(overview.map((v) => [v.name, v.targetRole, v.parent?.name ?? null])).toEqual([
      ["CV 4.1 - Acme", "AI Engineer", "Sample CV (copy)"],
      ["Sample CV (copy)", null, "Sample CV"],
      ["Sample CV", null, null],
    ]);
    expect(overview[0].parent).toEqual({ kind: "version", id: copy.id, name: "Sample CV (copy)" });
    expect(overview.every((v) => v.createdAt instanceof Date && v.inUse === false)).toBe(true);
  });
});

describe("editing a CV version's name and target role", () => {
  it("saves the trimmed name and target role, leaving the CV untouched", () => {
    const [{ id }] = listCvVersions(db);
    const before = getCvVersion(db, id)!;

    const updated = updateCvVersionDetails(db, id, { name: "  Sample CV - base ", targetRole: " AI Engineer " });

    expect(updated).toMatchObject({ id, name: "Sample CV - base", targetRole: "AI Engineer" });
    expect(getCvVersion(db, id)).toEqual({ ...before, name: "Sample CV - base", targetRole: "AI Engineer" });
  });

  it("clears the target role when it is left blank", () => {
    const [{ id }] = listCvVersions(db);
    updateCvVersionDetails(db, id, { name: "Sample CV", targetRole: "AI Engineer" });

    expect(updateCvVersionDetails(db, id, { name: "Sample CV", targetRole: "   " }).targetRole).toBeNull();
  });

  it("rejects a blank name and saves nothing", () => {
    const [{ id }] = listCvVersions(db);

    expect(() => updateCvVersionDetails(db, id, { name: "  ", targetRole: "AI Engineer" })).toThrow(CvVersionDetailsError);
    expect(getCvVersion(db, id)).toMatchObject({ name: "Sample CV", targetRole: null });
  });
});

describe("editing a CV version's content", () => {
  const edited: CvInput = {
    header: { name: "Jane Doe", title: "Full-Stack Engineer (AI / LLM Applications)", email: "jane@example.com" },
    sections: [
      { kind: "summary", text: "Builds LLM applications." },
      { kind: "skills", groups: [{ label: "Languages", items: ["Python", "TypeScript"] }] },
    ],
  };

  it("replaces the CV, keeping the version's name, target role and parent", () => {
    const [{ id }] = listCvVersions(db);
    const before = getCvVersion(db, id)!;

    const updated = updateCvVersionContent(db, id, edited);

    const expectedCv = {
      header: edited.header,
      sections: [
        { kind: "summary", heading: "Summary", text: "Builds LLM applications." },
        { kind: "skills", heading: "Skills", groups: [{ label: "Languages", items: ["Python", "TypeScript"] }] },
      ],
    };
    expect(updated.cv).toEqual(expectedCv);
    expect(getCvVersion(db, id)).toEqual({ ...before, cv: expectedCv });
  });

  it("rejects an invalid CV, naming each bad field, and saves nothing", () => {
    const [{ id }] = listCvVersions(db);
    const before = getCvVersion(db, id)!;
    const invalid = { ...edited, header: { ...edited.header, name: "  ", email: "not an email" } };

    let error: unknown;
    try {
      updateCvVersionContent(db, id, invalid);
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(CvValidationError);
    expect((error as CvValidationError).issues.map((i) => i.path)).toEqual(["header.name", "header.email"]);
    expect(getCvVersion(db, id)).toEqual(before);
  });
});

describe("when a version was last edited", () => {
  afterEach(() => vi.useRealTimers());

  it("starts as the creation time, and moves on every edit of the content or the details", () => {
    const [{ id }] = listCvVersions(db);
    const created = getCvVersion(db, id)!;
    expect(created.updatedAt.getTime()).toBeGreaterThanOrEqual(created.createdAt.getTime());
    expect(created.updatedAt.getTime() - created.createdAt.getTime()).toBeLessThan(5000);

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(created.updatedAt.getTime() + 60_000);
    const afterContent = updateCvVersionContent(db, id, created.cv);
    expect(afterContent.updatedAt.getTime()).toBe(created.updatedAt.getTime() + 60_000);

    vi.setSystemTime(created.updatedAt.getTime() + 120_000);
    const afterDetails = updateCvVersionDetails(db, id, { name: "Renamed", targetRole: "" });
    expect(afterDetails.updatedAt.getTime()).toBe(created.updatedAt.getTime() + 120_000);
    expect(listCvVersions(db)[0].updatedAt).toEqual(afterDetails.updatedAt);
  });

  it("is not moved by a refused edit", () => {
    const [{ id }] = listCvVersions(db);
    const before = getCvVersion(db, id)!;
    createApplication(db, { company: "Acme", position: "P", channel: "C", appliedOn: "2026-11-30", cvVersionId: id });

    expect(() => updateCvVersionContent(db, id, before.cv)).toThrow(CvVersionInUseError);

    expect(getCvVersion(db, id)!.updatedAt).toEqual(before.updatedAt);
  });
});

describe("a version that does not exist", () => {
  it("cannot be duplicated, renamed or edited", () => {
    expect(() => duplicateCvVersion(db, 999)).toThrow(CvVersionNotFoundError);
    expect(() => updateCvVersionDetails(db, 999, { name: "X", targetRole: "" })).toThrow(CvVersionNotFoundError);
    expect(() => updateCvVersionContent(db, 999, getCvVersion(db, 1)!.cv)).toThrow(CvVersionNotFoundError);
    expect(listCvVersions(db)).toHaveLength(1);
  });
});

describe("a version linked to an application", () => {
  function apply(cvVersionId: number) {
    return createApplication(db, {
      company: "Acme",
      position: "AI Engineer",
      channel: "Wellfound",
      appliedOn: "2026-11-30",
      cvVersionId,
    });
  }

  it("is in use, and its name and target role can no longer be edited", () => {
    const [base] = listCvVersions(db);
    const spare = duplicateCvVersion(db, base.id);
    apply(base.id);

    expect(isCvVersionInUse(db, base.id)).toBe(true);
    expect(isCvVersionInUse(db, spare.id)).toBe(false);
    expect(cvVersionOverview(db).map((v) => [v.id, v.inUse])).toEqual([
      [spare.id, false],
      [base.id, true],
    ]);
    expect(() => updateCvVersionDetails(db, base.id, { name: "Renamed", targetRole: "" })).toThrow(CvVersionInUseError);
    expect(getCvVersion(db, base.id)?.name).toBe("Sample CV");
  });

  it("refuses a save from the structured editor", () => {
    const [base] = listCvVersions(db);
    const before = getCvVersion(db, base.id)!.cv;
    apply(base.id);

    const edited = { ...before, header: { ...before.header, name: "Someone Else" } };
    expect(() => updateCvVersionContent(db, base.id, edited)).toThrow(CvVersionInUseError);
    expect(getCvVersion(db, base.id)?.cv).toEqual(before);
  });

  it("refuses an in-place update from any other code path, such as an editor saving the CV", () => {
    const [base] = listCvVersions(db);
    apply(base.id);

    expect(() =>
      db.update(cvVersions).set({ name: "Sneaky", cv: getCvVersion(db, base.id)!.cv }).where(eq(cvVersions.id, base.id)).run(),
    ).toThrow(/used by an application/);
    expect(getCvVersion(db, base.id)?.name).toBe("Sample CV");
  });

  it("can still be duplicated, and the copy is editable", () => {
    const [base] = listCvVersions(db);
    apply(base.id);

    const copy = duplicateCvVersion(db, base.id);
    expect(updateCvVersionDetails(db, copy.id, { name: "CV 4.1", targetRole: "" }).name).toBe("CV 4.1");
  });
});

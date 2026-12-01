import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createSampleCvVersion } from "@/cv/test-fixtures";
import { closePdfRenderer } from "@/cv/render-pdf";
import { openDb, type Db } from "@/db/client";
import { createCvVersion, getCvVersion, listCvVersions } from "@/cv/versions";
import { createApplication, getApplication } from "@/applications/applications";
import { isCvVersionInUse } from "@/cv/manage-versions";
import { runCvCommand, type CvCliIo } from "./cv-commands";
import type { ParsedCvArgs } from "./cv-args";

function harness(db: Db, stdin = "") {
  const out: string[] = [];
  const err: string[] = [];
  const io: CvCliIo = {
    db,
    readStdin: async () => stdin,
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
  };
  return {
    run: (command: ParsedCvArgs) => runCvCommand(command, io),
    stdout: () => out.join(""),
    stderr: () => err.join(""),
  };
}

const JD = "We are hiring an AI Engineer to build LLM features in TypeScript and Python, deployed on Kubernetes.";
const acme = { company: "Acme", position: "AI Engineer", channel: "Wellfound", appliedOn: "2026-11-30", jobDescription: JD };

let db: Db;
beforeEach(() => {
  db = openDb(":memory:");
  createSampleCvVersion(db);
});
afterAll(closePdfRenderer);

describe("tailor show", () => {
  it("prints the application's job description and its CV version's record in one call", async () => {
    const { id } = createApplication(db, { ...acme, cvVersionId: 1 });
    const cli = harness(db);
    expect(await cli.run({ kind: "tailor-show", applicationId: id })).toBe(0);
    expect(JSON.parse(cli.stdout())).toMatchObject({
      application: { id, company: "Acme", position: "AI Engineer", jobDescription: JD },
      source: { id: 1, name: "Sample CV", cv: getCvVersion(db, 1)!.cv },
    });
  });

  it("tailors the newest version when the application has none, or the version asked for", async () => {
    const newer = createCvVersion(db, { name: "CV 4.1", cv: getCvVersion(db, 1)!.cv });
    const { id } = createApplication(db, acme);

    const newest = harness(db);
    expect(await newest.run({ kind: "tailor-show", applicationId: id })).toBe(0);
    expect(JSON.parse(newest.stdout()).source.id).toBe(newer.id);

    const chosen = harness(db);
    expect(await chosen.run({ kind: "tailor-show", applicationId: id, fromId: 1 })).toBe(0);
    expect(JSON.parse(chosen.stdout()).source.id).toBe(1);
  });

  it("explains an application without a job description, an unknown application and an unknown version", async () => {
    const { id } = createApplication(db, { ...acme, jobDescription: "" });
    const noJd = harness(db);
    expect(await noJd.run({ kind: "tailor-show", applicationId: id })).toBe(1);
    expect(noJd.stderr()).toContain(`Application ${id} has no job description`);
    expect(noJd.stderr()).toContain(`/applications/${id}/edit`);

    const unknownApplication = harness(db);
    expect(await unknownApplication.run({ kind: "tailor-show", applicationId: 99 })).toBe(1);
    expect(unknownApplication.stderr()).toContain("No application with id 99");

    const withJd = createApplication(db, acme);
    const unknownVersion = harness(db);
    expect(await unknownVersion.run({ kind: "tailor-show", applicationId: withJd.id, fromId: 99 })).toBe(1);
    expect(unknownVersion.stderr()).toContain("No CV version with id 99");
  });

  it("explains that there is no CV version to tailor in an empty database", async () => {
    const empty = openDb(":memory:");
    const { id } = createApplication(empty, acme);
    const cli = harness(empty);
    expect(await cli.run({ kind: "tailor-show", applicationId: id })).toBe(1);
    expect(cli.stderr()).toContain("no CV version to tailor");
    expect(cli.stderr()).toContain("yarn cv create");
  });
});

/** The seed CV with Kubernetes added to its first skills group. */
function withKubernetes(db: Db) {
  const cv = structuredClone(getCvVersion(db, 1)!.cv);
  const skills = cv.sections.find((section) => section.kind === "skills")!;
  skills.groups[0].items.push("Kubernetes");
  return cv;
}

describe("tailor save", () => {
  it("stores the tailored version, links it to the application and reports the keyword score before and after", async () => {
    const { id } = createApplication(db, { ...acme, cvVersionId: 1 });
    const cli = harness(db, JSON.stringify(withKubernetes(db)));
    expect(await cli.run({ kind: "tailor-save", applicationId: id })).toBe(0);
    const result = JSON.parse(cli.stdout());

    expect(result.version).toMatchObject({ name: "Sample CV - Acme", targetRole: "AI Engineer", parentId: 1 });
    expect(getCvVersion(db, result.version.id)!.cv).toEqual(withKubernetes(db));
    expect(getApplication(db, id)!.cvVersionId).toBe(result.version.id);
    expect(isCvVersionInUse(db, result.version.id)).toBe(true);

    const { before, after, gained, lost } = result.ats;
    expect(before).toMatchObject({ versionId: 1, passed: true, pageCount: 1 });
    expect(before.keywords.missing).toContainEqual({ term: "Kubernetes", category: "tool" });
    expect(after).toMatchObject({ versionId: result.version.id, passed: true, pageCount: 1 });
    expect(after.keywords.score).toBeGreaterThan(before.keywords.score);
    expect(gained).toEqual([{ term: "Kubernetes", category: "tool" }]);
    expect(lost).toEqual([]);
  });
});

describe("tailor save replacing a version", () => {
  it("says which version the application used before, which stays locked", async () => {
    const { id } = createApplication(db, { ...acme, cvVersionId: 1 });
    const cli = harness(db, JSON.stringify(withKubernetes(db)));
    expect(await cli.run({ kind: "tailor-save", applicationId: id })).toBe(0);
    expect(cli.stderr()).toContain(`application ${id} used CV version 1 (Sample CV)`);
    expect(isCvVersionInUse(db, 1)).toBe(true);
  });

  it("says nothing when the application had no version", async () => {
    const { id } = createApplication(db, acme);
    const cli = harness(db, JSON.stringify(withKubernetes(db)));
    expect(await cli.run({ kind: "tailor-save", applicationId: id })).toBe(0);
    expect(cli.stderr()).toBe("");
  });
});

describe("tailor check", () => {
  it("reports the keyword score before and after for a draft, without storing anything", async () => {
    const { id } = createApplication(db, { ...acme, cvVersionId: 1 });
    const cli = harness(db, JSON.stringify(withKubernetes(db)));
    expect(await cli.run({ kind: "tailor-check", applicationId: id })).toBe(0);
    const { before, after, gained } = JSON.parse(cli.stdout());
    expect(before.versionId).toBe(1);
    expect(after.versionId).toBeNull();
    expect(gained).toEqual([{ term: "Kubernetes", category: "tool" }]);
    expect(listCvVersions(db)).toHaveLength(1);
    expect(getApplication(db, id)!.cvVersionId).toBe(1);
  });
});

describe("invalid drafts", () => {
  it("names each invalid field and saves nothing", async () => {
    const { id } = createApplication(db, { ...acme, cvVersionId: 1 });
    const draft = JSON.stringify({ header: { name: "", title: "T", email: "nope" }, sections: [] });
    for (const kind of ["tailor-check", "tailor-save"] as const) {
      const cli = harness(db, draft);
      expect(await cli.run({ kind, applicationId: id })).toBe(1);
      expect(cli.stderr()).toMatch(/header\.email: /);
      expect(cli.stderr()).toMatch(/header\.name: /);
    }
    expect(listCvVersions(db)).toHaveLength(1);
    expect(getApplication(db, id)!.cvVersionId).toBe(1);
  });
});

describe("tailor ai-ats", () => {
  const check = {
    matched: [{ requirement: "Developer (role title)", evidence: "Software Engineer at Acme" }],
    missing: [{ requirement: "Terraform", note: "Not in the CV; do not add unless true." }],
  };

  it("stores Claude's check against the application's CV version, and tailor show prints the latest", async () => {
    const { id } = createApplication(db, { ...acme, cvVersionId: 1 });
    const cli = harness(db, JSON.stringify(check));
    expect(await cli.run({ kind: "tailor-ai-ats", applicationId: id })).toBe(0);
    expect(JSON.parse(cli.stdout())).toMatchObject({ applicationId: id, cvVersionId: 1, ...check });

    const show = harness(db);
    await show.run({ kind: "tailor-show", applicationId: id });
    expect(JSON.parse(show.stdout()).aiAts).toMatchObject({ cvVersionId: 1, ...check });
  });

  it("records the version asked for, and needs one when the application has none", async () => {
    const { id } = createApplication(db, acme);
    const noVersion = harness(db, JSON.stringify(check));
    expect(await noVersion.run({ kind: "tailor-ai-ats", applicationId: id })).toBe(1);
    expect(noVersion.stderr()).toContain("--version");

    const chosen = harness(db, JSON.stringify(check));
    expect(await chosen.run({ kind: "tailor-ai-ats", applicationId: id, versionId: 1 })).toBe(0);
    expect(JSON.parse(chosen.stdout()).cvVersionId).toBe(1);
  });

  it("locks the version it judged, so the check cannot go stale", async () => {
    const other = createCvVersion(db, { name: "CV 4.1", cv: getCvVersion(db, 1)!.cv });
    const { id } = createApplication(db, { ...acme, cvVersionId: 1 });
    expect(await harness(db, JSON.stringify(check)).run({ kind: "tailor-ai-ats", applicationId: id, versionId: other.id })).toBe(0);
    expect(isCvVersionInUse(db, other.id)).toBe(true);
  });

  it("names each invalid field and stores nothing", async () => {
    const { id } = createApplication(db, { ...acme, cvVersionId: 1 });
    const cli = harness(db, JSON.stringify({ matched: [{ requirement: "Python" }], missing: [{ requirement: " " }] }));
    expect(await cli.run({ kind: "tailor-ai-ats", applicationId: id })).toBe(1);
    expect(cli.stderr()).toMatch(/matched\.0\.evidence: /);
    expect(cli.stderr()).toMatch(/missing\.0\.requirement: /);
    expect(cli.stderr()).toContain("Nothing was saved");

    const show = harness(db);
    await show.run({ kind: "tailor-show", applicationId: id });
    expect(JSON.parse(show.stdout()).aiAts).toBeNull();
  });
});

describe("help", () => {
  it("documents the tailor commands and their options", async () => {
    const cli = harness(db);
    await cli.run({ kind: "help" });
    for (const text of ["tailor show", "tailor check", "tailor save", "tailor ai-ats", "--from", "--version", ".claude/skills/tailor-cv"]) {
      expect(cli.stdout()).toContain(text);
    }
  });
});

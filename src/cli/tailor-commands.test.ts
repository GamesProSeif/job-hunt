import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createSampleCvVersion, sampleCv, twoPageCv } from "@/cv/test-fixtures";
import { setPageLimit } from "@/settings/page-limit";
import { closePdfRenderer } from "@/cv/render-pdf";
import { openDb, type Db } from "@/db/client";
import { createCvVersion, getCvVersion, listCvVersions } from "@/cv/versions";
import { createApplication, getApplication } from "@/applications/applications";
import { isCvVersionInUse } from "@/cv/manage-versions";
import { getMasterProfile, setMasterProfile } from "@/cv/master-profile";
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
  setMasterProfile(db, sampleCv);
});
afterAll(closePdfRenderer);

describe("tailor show", () => {
  it("prints the application's job description, the master profile and the comparison version in one call", async () => {
    const { id } = createApplication(db, { ...acme, cvVersionId: 1 });
    const cli = harness(db);
    expect(await cli.run({ kind: "tailor-show", applicationId: id })).toBe(0);
    expect(JSON.parse(cli.stdout())).toMatchObject({
      application: { id, company: "Acme", position: "AI Engineer", jobDescription: JD },
      masterProfile: getMasterProfile(db),
      compareWith: { id: 1, name: "Sample CV", cv: getCvVersion(db, 1)!.cv },
      pageLimit: 1,
    });
  });

  it("prints the page limit the tailored CV must fit", async () => {
    setPageLimit(db, 2);
    const { id } = createApplication(db, acme);
    const cli = harness(db);
    expect(await cli.run({ kind: "tailor-show", applicationId: id })).toBe(0);
    expect(JSON.parse(cli.stdout()).pageLimit).toBe(2);
  });

  it("compares with the newest version when the application has none, or the version asked for", async () => {
    const newer = createCvVersion(db, { name: "CV 4.1", cv: getCvVersion(db, 1)!.cv });
    const { id } = createApplication(db, acme);

    const newest = harness(db);
    expect(await newest.run({ kind: "tailor-show", applicationId: id })).toBe(0);
    expect(JSON.parse(newest.stdout()).compareWith.id).toBe(newer.id);

    const chosen = harness(db);
    expect(await chosen.run({ kind: "tailor-show", applicationId: id, fromId: 1 })).toBe(0);
    expect(JSON.parse(chosen.stdout()).compareWith.id).toBe(1);
  });

  it("prints no comparison version when there is none", async () => {
    const fresh = openDb(":memory:");
    setMasterProfile(fresh, sampleCv);
    const { id } = createApplication(fresh, acme);
    const cli = harness(fresh);
    expect(await cli.run({ kind: "tailor-show", applicationId: id })).toBe(0);
    expect(JSON.parse(cli.stdout()).compareWith).toBeNull();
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
});

describe("tailoring without a master profile", () => {
  it("fails clearly for show, check and save, saving nothing", async () => {
    const noProfile = openDb(":memory:");
    createSampleCvVersion(noProfile);
    const { id } = createApplication(noProfile, { ...acme, cvVersionId: 1 });
    for (const kind of ["tailor-show", "tailor-check", "tailor-save"] as const) {
      const cli = harness(noProfile, JSON.stringify(sampleCv));
      expect(await cli.run({ kind, applicationId: id })).toBe(1);
      expect(cli.stderr()).toContain("no master profile");
      expect(cli.stderr()).toContain("/profile");
    }
    expect(listCvVersions(noProfile)).toHaveLength(1);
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
  it("stores the tailored version, links it to the application and reports the structure checks before and after", async () => {
    const { id } = createApplication(db, { ...acme, cvVersionId: 1 });
    const cli = harness(db, JSON.stringify(withKubernetes(db)));
    expect(await cli.run({ kind: "tailor-save", applicationId: id })).toBe(0);
    const result = JSON.parse(cli.stdout());

    expect(result.version).toMatchObject({ name: "Acme - AI Engineer", targetRole: "AI Engineer", parentId: null, fromMasterProfile: true });
    expect(getCvVersion(db, result.version.id)!.cv).toEqual(withKubernetes(db));
    expect(getApplication(db, id)!.cvVersionId).toBe(result.version.id);
    expect(isCvVersionInUse(db, result.version.id)).toBe(true);

    const { before, after } = result.ats;
    expect(before).toMatchObject({ versionId: 1, passed: true, pageCount: 1 });
    expect(after).toMatchObject({ versionId: result.version.id, passed: true, pageCount: 1 });
    expect(result.ats).not.toHaveProperty("gained");
    expect(result.ats).not.toHaveProperty("lost");
    expect(before).not.toHaveProperty("keywords");
    expect(after).not.toHaveProperty("keywords");
  });
});

describe("tailor save with --from", () => {
  it("still records the version as made from the master profile, comparing against the version asked for", async () => {
    createCvVersion(db, { name: "CV 4.1", cv: getCvVersion(db, 1)!.cv }); // the newest, so only --from picks version 1
    const { id } = createApplication(db, acme);
    const cli = harness(db, JSON.stringify(withKubernetes(db)));
    expect(await cli.run({ kind: "tailor-save", applicationId: id, fromId: 1 })).toBe(0);
    const result = JSON.parse(cli.stdout());
    expect(result.version).toMatchObject({ parentId: null, fromMasterProfile: true });
    expect(result.ats.before.versionId).toBe(1);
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
  it("reports the structure checks before and after for a draft, without storing anything", async () => {
    const { id } = createApplication(db, { ...acme, cvVersionId: 1 });
    const cli = harness(db, JSON.stringify(withKubernetes(db)));
    expect(await cli.run({ kind: "tailor-check", applicationId: id })).toBe(0);
    const { before, after, ...rest } = JSON.parse(cli.stdout());
    expect(before).toMatchObject({ versionId: 1, passed: true, pageCount: 1, pageLimit: 1 });
    expect(after).toMatchObject({ versionId: null, passed: true, pageCount: 1, pageLimit: 1 });
    expect(rest).toEqual({});
    expect(listCvVersions(db)).toHaveLength(1);
    expect(getApplication(db, id)!.cvVersionId).toBe(1);
  });
});

describe("tailor check with no comparison version", () => {
  it("reports the draft's own check only", async () => {
    const fresh = openDb(":memory:");
    setMasterProfile(fresh, sampleCv);
    const { id } = createApplication(fresh, acme);
    const cli = harness(fresh, JSON.stringify(sampleCv));
    expect(await cli.run({ kind: "tailor-check", applicationId: id })).toBe(0);
    const report = JSON.parse(cli.stdout());
    expect(report.before).toBeNull();
    expect(report.after).toMatchObject({ versionId: null, passed: true, pageCount: 1 });
    expect(report).not.toHaveProperty("gained");
    expect(cli.stderr()).toBe("");
  });
});

describe("tailoring against the page limit", () => {
  it("tailor check fails and warns about a draft past the limit, and passes it within", async () => {
    const { id } = createApplication(db, { ...acme, cvVersionId: 1 });

    const overLimit = harness(db, JSON.stringify(twoPageCv));
    expect(await overLimit.run({ kind: "tailor-check", applicationId: id })).toBe(0);
    expect(JSON.parse(overLimit.stdout()).after).toMatchObject({ passed: false, pageCount: 2, pageLimit: 1 });
    expect(overLimit.stderr()).toBe("Warning: The CV runs to 2 pages; the page limit is 1 page.\n");

    setPageLimit(db, 2);
    const withinLimit = harness(db, JSON.stringify(twoPageCv));
    expect(await withinLimit.run({ kind: "tailor-check", applicationId: id })).toBe(0);
    expect(JSON.parse(withinLimit.stdout()).after).toMatchObject({ passed: true, pageCount: 2, pageLimit: 2 });
    expect(withinLimit.stderr()).toBe("");
  });

  it("tailor save warns only past the limit", async () => {
    const overLimit = harness(db, JSON.stringify(twoPageCv));
    expect(await overLimit.run({ kind: "tailor-save", applicationId: createApplication(db, acme).id })).toBe(0);
    expect(overLimit.stderr()).toBe("Warning: The CV runs to 2 pages; the page limit is 1 page.\n");

    setPageLimit(db, 2);
    const withinLimit = harness(db, JSON.stringify(twoPageCv));
    expect(await withinLimit.run({ kind: "tailor-save", applicationId: createApplication(db, acme).id })).toBe(0);
    expect(withinLimit.stderr()).toBe("");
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
    score: 72,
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

  it("does not lock the version it judged", async () => {
    const other = createCvVersion(db, { name: "CV 4.1", cv: getCvVersion(db, 1)!.cv });
    const { id } = createApplication(db, { ...acme, cvVersionId: 1 });
    expect(await harness(db, JSON.stringify(check)).run({ kind: "tailor-ai-ats", applicationId: id, versionId: other.id })).toBe(0);
    expect(isCvVersionInUse(db, other.id)).toBe(false);
  });

  it.each([
    ["no score", undefined],
    ["a score below 0", -1],
    ["a score above 100", 101],
    ["a fractional score", 72.5],
    ["a score that is not a number", "high"],
  ])("rejects a check with %s, storing nothing", async (_name, score) => {
    const { id } = createApplication(db, { ...acme, cvVersionId: 1 });
    const cli = harness(db, JSON.stringify({ ...check, score }));
    expect(await cli.run({ kind: "tailor-ai-ats", applicationId: id })).toBe(1);
    expect(cli.stderr()).toMatch(/score: /);
    expect(cli.stderr()).toContain("Nothing was saved");
    const show = harness(db);
    await show.run({ kind: "tailor-show", applicationId: id });
    expect(JSON.parse(show.stdout()).aiAts).toBeNull();
  });

  it("names each invalid field and stores nothing", async () => {
    const { id } = createApplication(db, { ...acme, cvVersionId: 1 });
    const cli = harness(db, JSON.stringify({ score: 50, matched: [{ requirement: "Python" }], missing: [{ requirement: " " }] }));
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
    for (const text of ["tailor show", "tailor check", "tailor save", "tailor ai-ats", "--from", "--version", ".claude/skills/tailor-cv", "master profile"]) {
      expect(cli.stdout()).toContain(text);
    }
  });
});

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createSampleCvVersion, sampleCv, twoPageCv } from "@/cv/test-fixtures";
import { setPageLimit } from "@/settings/page-limit";
import { getDocumentProxy } from "unpdf";
import { closePdfRenderer } from "@/cv/render-pdf";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDb, type Db } from "@/db/client";
import { createCvVersion, getCvVersion, listCvVersions } from "@/cv/versions";
import { isCvVersionInUse } from "@/cv/manage-versions";
import { getMasterProfile, setMasterProfile } from "@/cv/master-profile";
import { createApplication, todayIsoDate } from "@/applications/applications";
import { COVER_LETTER_EXAMPLE, CV_RECORD_EXAMPLE, runCvCommand, type CvCliIo } from "./cv-commands";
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

let db: Db;
beforeEach(() => {
  db = openDb(":memory:");
  createSampleCvVersion(db);
});

describe("list", () => {
  it("lists versions with id, name, target role, parent and created date as JSON", async () => {
    const seed = createCvVersion(db, {
      name: "CV 4.1 - Acme",
      cv: { header: { name: "A", title: "T", email: "a@example.com" }, sections: [] },
      targetRole: "AI Engineer",
      parentId: 1,
    });
    const cli = harness(db);
    expect(await cli.run({ kind: "list", json: true })).toBe(0);
    const versions = JSON.parse(cli.stdout());
    expect(versions).toHaveLength(2);
    expect(versions[0]).toMatchObject({ id: 1, name: "Sample CV", targetRole: null, parentId: null });
    expect(versions[1]).toEqual({
      id: seed.id,
      name: "CV 4.1 - Acme",
      targetRole: "AI Engineer",
      parentId: 1,
      fromMasterProfile: false,
      createdAt: seed.createdAt.toISOString(),
    });
  });

  it("names the master profile as the parent of a version made from it", async () => {
    setMasterProfile(db, sampleCv);
    const created = harness(db);
    expect(await created.run({ kind: "create", name: "CV - Acme", fromProfile: true })).toBe(0);
    const cli = harness(db);
    expect(await cli.run({ kind: "list", json: false })).toBe(0);
    expect(cli.stdout().trim().split("\n")[2]).toMatch(/^2\s+CV - Acme\s+-\s+Master profile\s+\d{4}/);
  });

  it("prints a readable table by default", async () => {
    const cli = harness(db);
    expect(await cli.run({ kind: "list", json: false })).toBe(0);
    const [header, row] = cli.stdout().trim().split("\n");
    expect(header).toMatch(/ID\s+NAME\s+TARGET ROLE\s+PARENT\s+CREATED/);
    expect(row).toMatch(/^1\s+Sample CV\s+-\s+-\s+\d{4}-\d{2}-\d{2}/);
  });
});

describe("profile", () => {
  it("fails clearly when there is no master profile yet", async () => {
    const cli = harness(db);
    expect(await cli.run({ kind: "profile-show" })).toBe(1);
    expect(cli.stderr()).toContain("no master profile");
    expect(cli.stderr()).toContain("yarn cv profile set");
  });

  it("sets the master profile from stdin and shows it back in the shape set takes", async () => {
    const set = harness(db, JSON.stringify(sampleCv));
    expect(await set.run({ kind: "profile-set" })).toBe(0);
    const show = harness(db);
    expect(await show.run({ kind: "profile-show" })).toBe(0);
    expect(JSON.parse(show.stdout())).toEqual(getMasterProfile(db));
  });

  it("validates the profile like a version, storing nothing when it is invalid", async () => {
    const cli = harness(db, JSON.stringify({ header: { name: "", title: "T", email: "nope" }, sections: [] }));
    expect(await cli.run({ kind: "profile-set" })).toBe(1);
    expect(cli.stderr()).toMatch(/header\.email: /);
    expect(getMasterProfile(db)).toBeUndefined();
  });

  it("creates a version from the master profile without reading stdin, and explains when there is none", async () => {
    const missing = harness(db);
    expect(await missing.run({ kind: "create", name: "CV - Acme", fromProfile: true })).toBe(1);
    expect(missing.stderr()).toContain("no master profile");

    setMasterProfile(db, sampleCv);
    const cli = harness(db);
    expect(await cli.run({ kind: "create", name: "CV - Acme", fromProfile: true, targetRole: "AI Engineer" })).toBe(0);
    const created = JSON.parse(cli.stdout());
    expect(created).toMatchObject({ name: "CV - Acme", targetRole: "AI Engineer", parentId: null, fromMasterProfile: true });
    expect(getCvVersion(db, created.id)!.cv).toEqual(getMasterProfile(db));
  });
});

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "cv-cli-"));
}

describe("export and create", () => {
  it("exports a version's CV as JSON on stdout", async () => {
    const cli = harness(db);
    expect(await cli.run({ kind: "export", id: 1 })).toBe(0);
    expect(JSON.parse(cli.stdout())).toEqual(getCvVersion(db, 1)!.cv);
  });

  it("exports to a file when asked, keeping stdout empty", async () => {
    const file = path.join(tempDir(), "cv.json");
    const cli = harness(db);
    expect(await cli.run({ kind: "export", id: 1, out: file })).toBe(0);
    expect(JSON.parse(fs.readFileSync(file, "utf8"))).toEqual(getCvVersion(db, 1)!.cv);
    expect(cli.stdout()).toBe("");
  });

  it("round trips: exporting and creating from that JSON gives an identical CV", async () => {
    const exporter = harness(db);
    await exporter.run({ kind: "export", id: 1 });

    const creator = harness(db, exporter.stdout());
    expect(await creator.run({ kind: "create", name: "CV 4.1", parentId: 1, targetRole: "AI Engineer" })).toBe(0);
    const created = JSON.parse(creator.stdout());
    expect(created).toMatchObject({ name: "CV 4.1", parentId: 1, targetRole: "AI Engineer" });
    expect(getCvVersion(db, created.id)!.cv).toEqual(getCvVersion(db, 1)!.cv);
  });

  it("creates from a file and never touches existing versions", async () => {
    const file = path.join(tempDir(), "cv.json");
    const original = getCvVersion(db, 1)!;
    fs.writeFileSync(file, JSON.stringify({ ...original.cv, header: { ...original.cv.header, title: "AI Engineer" } }));
    const cli = harness(db);
    expect(await cli.run({ kind: "create", name: "Sample CV", file })).toBe(0);
    expect(listCvVersions(db).map((v) => v.name)).toEqual(["Sample CV", "Sample CV"]);
    expect(getCvVersion(db, 1)).toEqual(original);
    expect(getCvVersion(db, 2)!.cv.header.title).toBe("AI Engineer");
  });

  it("reports an output file it cannot write instead of crashing", async () => {
    const cli = harness(db);
    expect(await cli.run({ kind: "export", id: 1, out: path.join(tempDir(), "missing", "cv.json") })).toBe(1);
    expect(cli.stderr()).toContain("Could not write");
  });

  it("reports an unknown version with a non-zero exit code", async () => {
    const cli = harness(db);
    expect(await cli.run({ kind: "export", id: 99 })).toBe(1);
    expect(cli.stderr()).toContain("No CV version with id 99");
    expect(await cli.run({ kind: "create", name: "X", parentId: 99 })).toBe(1);
    expect(cli.stderr()).toContain("No CV version with id 99");
    expect(listCvVersions(db)).toHaveLength(1);
  });
});

describe("validation errors", () => {
  it("names each offending field path and why, and stores nothing", async () => {
    const cv = { header: { name: "A", title: "T", email: "not-an-email" }, sections: [{ kind: "skills", groups: [{ label: "Langs", items: [] }] }] };
    const cli = harness(db, JSON.stringify(cv));
    expect(await cli.run({ kind: "create", name: "Bad" })).toBe(1);
    expect(cli.stderr()).toMatch(/header\.email: .+/);
    expect(cli.stderr()).toMatch(/sections\.0\.groups\.0\.items: .+/);
    expect(cli.stdout()).toBe("");
    expect(listCvVersions(db)).toHaveLength(1);
  });

  it("rejects input that is not JSON", async () => {
    const cli = harness(db, "{ header: ");
    expect(await cli.run({ kind: "create", name: "Bad" })).toBe(1);
    expect(cli.stderr()).toContain("not valid JSON");
  });

  it("rejects empty stdin with a hint", async () => {
    const cli = harness(db, "  \n");
    expect(await cli.run({ kind: "create", name: "Bad" })).toBe(1);
    expect(cli.stderr()).toContain("--file");
  });
});

describe("pdf", () => {
  afterAll(closePdfRenderer);

  it("exports a version to a PDF file and reports its page count", async () => {
    const file = path.join(tempDir(), "out.pdf");
    const cli = harness(db);
    expect(await cli.run({ kind: "pdf", id: 1, out: file })).toBe(0);
    const pdf = new Uint8Array(fs.readFileSync(file));
    expect((await getDocumentProxy(pdf)).numPages).toBe(1);
    expect(cli.stdout()).toContain(`Wrote ${file} (1 page)`);
    expect(cli.stderr()).toBe("");
  });

  it("warns only when the CV runs past the page limit, naming the limit", async () => {
    const long = createCvVersion(db, { name: "Long", cv: twoPageCv });
    const file = path.join(tempDir(), "long.pdf");

    const withinLimit = harness(db);
    setPageLimit(db, 2);
    expect(await withinLimit.run({ kind: "pdf", id: long.id, out: file })).toBe(0);
    expect(withinLimit.stdout()).toContain("(2 pages)");
    expect(withinLimit.stderr()).toBe("");

    const overLimit = harness(db);
    setPageLimit(db, 1);
    expect(await overLimit.run({ kind: "pdf", id: long.id, out: file })).toBe(0);
    expect(overLimit.stderr()).toBe("Warning: The CV runs to 2 pages; the page limit is 1 page.\n");
  });
});

describe("ats", () => {
  afterAll(closePdfRenderer);

  it("prints the structural check of a version's PDF as JSON", async () => {
    const cli = harness(db);
    expect(await cli.run({ kind: "ats", id: 1 })).toBe(0);
    const report = JSON.parse(cli.stdout());
    expect(report).toMatchObject({ passed: true, pageCount: 1, pageLimit: 1, problems: [], keywords: null, structure: { problems: [] } });
    expect(report.structure.sections.found).toEqual(["Summary", "Experience", "Education", "Projects", "Skills"]);
    expect(cli.stderr()).toBe("");
  });

  it("fails a CV past the user's page limit and passes it within", async () => {
    const long = createCvVersion(db, { name: "Long", cv: twoPageCv });

    const overLimit = harness(db);
    expect(await overLimit.run({ kind: "ats", id: long.id })).toBe(0);
    expect(JSON.parse(overLimit.stdout())).toMatchObject({ passed: false, pageCount: 2, pageLimit: 1 });

    setPageLimit(db, 2);
    const withinLimit = harness(db);
    expect(await withinLimit.run({ kind: "ats", id: long.id })).toBe(0);
    expect(JSON.parse(withinLimit.stdout())).toMatchObject({ passed: true, pageCount: 2, pageLimit: 2, problems: [] });
  });

  it("scores keywords against a job description piped on stdin", async () => {
    const cli = harness(db, "Python and Kubernetes engineer");
    expect(await cli.run({ kind: "ats", id: 1, job: "stdin" })).toBe(0);
    expect(JSON.parse(cli.stdout()).keywords).toEqual({
      score: 50,
      matched: [{ term: "Python", category: "tool" }],
      missing: [{ term: "Kubernetes", category: "tool" }],
    });
  });

  it("reads the job description from a file", async () => {
    const file = path.join(tempDir(), "jd.txt");
    fs.writeFileSync(file, "Kubernetes");
    const cli = harness(db);
    expect(await cli.run({ kind: "ats", id: 1, job: { file } })).toBe(0);
    expect(JSON.parse(cli.stdout()).keywords.score).toBe(0);
  });

  it("reports a failing check in the JSON, still with exit code 0", async () => {
    const broken = createCvVersion(db, {
      name: "Ambiguous heading",
      cv: {
        header: { name: "Bea", title: "Engineer", email: "bea@example.com" },
        // A summary that reads just "Skills" looks like a second Skills heading to an ATS.
        sections: [{ kind: "skills", groups: [{ label: "Tools", items: ["Docker"] }] }, { kind: "summary", heading: "Profile", text: "Skills" }],
      },
    });
    const cli = harness(db);
    expect(await cli.run({ kind: "ats", id: broken.id })).toBe(0);
    const report = JSON.parse(cli.stdout());
    expect(report.passed).toBe(false);
    expect(report.structure.problems).not.toEqual([]);
  });

  it("rejects an empty job description and an unknown version", async () => {
    const empty = harness(db, " ");
    expect(await empty.run({ kind: "ats", id: 1, job: "stdin" })).toBe(1);
    expect(empty.stderr()).toContain("job description");
    const unknown = harness(db);
    expect(await unknown.run({ kind: "ats", id: 99 })).toBe(1);
    expect(unknown.stderr()).toContain("No CV version with id 99");
  });
});

describe("application", () => {
  const acme = { company: "Acme", position: "AI Engineer", channel: "Wellfound" };
  const jd = "We build LLM features in TypeScript.\nRemote, EMEA.";

  it("creates an application with its job description from stdin, and shows it back in full", async () => {
    const create = harness(db, jd);
    const code = await create.run({
      kind: "application-create",
      application: { ...acme, postingUrl: "https://acme.example/jobs/42", appliedOn: "2026-11-30", cvVersionId: 1 },
      job: "stdin",
    });
    expect(create.stderr()).toBe("");
    expect(code).toBe(0);
    const { id } = JSON.parse(create.stdout());

    const show = harness(db);
    expect(await show.run({ kind: "application-show", id })).toBe(0);
    expect(JSON.parse(show.stdout())).toMatchObject({
      id,
      ...acme,
      postingUrl: "https://acme.example/jobs/42",
      appliedOn: "2026-11-30",
      jobDescription: jd,
      cvVersion: { id: 1, name: "Sample CV" },
    });
  });

  it("reads the job description from a file, dates the application today by default, and locks its CV version", async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "cv-cli-")), "jd.txt");
    fs.writeFileSync(file, jd);
    const cli = harness(db);
    expect(await cli.run({ kind: "application-create", application: { ...acme, cvVersionId: 1 }, job: { file } })).toBe(0);
    const created = JSON.parse(cli.stdout());

    const iso = todayIsoDate();
    expect(created).toMatchObject({ appliedOn: iso, jobDescription: jd });
    expect(isCvVersionInUse(db, 1)).toBe(true);
  });

  it("rejects invalid fields one line each and an unknown CV version, saving nothing", async () => {
    const invalid = harness(db);
    expect(await invalid.run({ kind: "application-create", application: { ...acme, company: " ", postingUrl: "acme", appliedOn: "30/11/2026" } })).toBe(1);
    expect(invalid.stderr()).toMatch(/company: /);
    expect(invalid.stderr()).toMatch(/postingUrl: /);
    expect(invalid.stderr()).toMatch(/appliedOn: /);
    expect(invalid.stderr()).toContain("Nothing was saved");

    const unknown = harness(db);
    expect(await unknown.run({ kind: "application-create", application: { ...acme, cvVersionId: 99 } })).toBe(1);
    expect(unknown.stderr()).toContain("No CV version with id 99");

    const list = harness(db);
    await list.run({ kind: "application-list" });
    expect(JSON.parse(list.stdout())).toEqual([]);
  });

  it("lists applications newest first as JSON, without their job descriptions", async () => {
    await harness(db).run({ kind: "application-create", application: { ...acme, appliedOn: "2026-11-01" } });
    await harness(db, jd).run({ kind: "application-create", application: { ...acme, company: "Globex", appliedOn: "2026-11-02" }, job: "stdin" });

    const cli = harness(db);
    expect(await cli.run({ kind: "application-list" })).toBe(0);
    const listed = JSON.parse(cli.stdout());
    expect(listed.map((a: { company: string }) => a.company)).toEqual(["Globex", "Acme"]);
    expect(listed[0]).not.toHaveProperty("jobDescription");
  });

  it("reports an unknown application with a non-zero exit code", async () => {
    const cli = harness(db);
    expect(await cli.run({ kind: "application-show", id: 5 })).toBe(1);
    expect(cli.stderr()).toContain("No application with id 5");
  });
});

describe("application pipeline", () => {
  const acme = { company: "Acme", position: "AI Engineer", channel: "Wellfound", appliedOn: "2026-11-02" };

  async function recordAcme(company = "Acme"): Promise<number> {
    const cli = harness(db);
    await cli.run({ kind: "application-create", application: { ...acme, company } });
    return JSON.parse(cli.stdout()).id;
  }

  async function show(id: number) {
    const cli = harness(db);
    await cli.run({ kind: "application-show", id });
    return JSON.parse(cli.stdout());
  }

  it("records a status change and shows the application's status history", async () => {
    const id = await recordAcme();

    const cli = harness(db);
    expect(await cli.run({ kind: "application-status", id, status: "screening", changedOn: "2026-11-10", note: "Call booked" })).toBe(0);
    expect(JSON.parse(cli.stdout())).toMatchObject({ id, status: "screening" });

    const shown = await show(id);
    expect(shown.status).toBe("screening");
    expect(shown.history.map((e: { status: string; changedOn: string; note: string | null }) => [e.status, e.changedOn, e.note])).toEqual([
      ["applied", "2026-11-02", null],
      ["screening", "2026-11-10", "Call booked"],
    ]);
  });

  it("dates a status change today by default", async () => {
    const id = await recordAcme();
    await harness(db).run({ kind: "application-status", id, status: "interview" });

    expect((await show(id)).history[1].changedOn).toBe(todayIsoDate());
  });

  it("rejects an unknown status or an unknown application, saving nothing", async () => {
    const id = await recordAcme();

    const bad = harness(db);
    expect(await bad.run({ kind: "application-status", id, status: "hired" })).toBe(1);
    expect(bad.stderr()).toMatch(/status: .*screening/);
    expect(bad.stderr()).toContain("Nothing was saved");
    expect((await show(id)).history).toHaveLength(1);

    const unknown = harness(db);
    expect(await unknown.run({ kind: "application-status", id: 99, status: "interview" })).toBe(1);
    expect(unknown.stderr()).toContain("No application with id 99");
  });

  it("filters the list by status", async () => {
    const id = await recordAcme();
    await recordAcme("Globex");
    await harness(db).run({ kind: "application-status", id, status: "interview" });

    const cli = harness(db);
    expect(await cli.run({ kind: "application-list", status: "interview" })).toBe(0);
    expect(JSON.parse(cli.stdout()).map((a: { company: string }) => a.company)).toEqual(["Acme"]);
  });

  it("sets and clears follow-up dates, and lists those due", async () => {
    const id = await recordAcme();
    const later = await recordAcme("Globex");

    expect(await harness(db).run({ kind: "application-follow-up", id, followUpOn: "2026-11-29" })).toBe(0);
    expect(await harness(db).run({ kind: "application-follow-up", id: later, followUpOn: "2026-12-05" })).toBe(0);
    const bad = harness(db);
    expect(await bad.run({ kind: "application-follow-up", id, followUpOn: "soon" })).toBe(1);
    expect(bad.stderr()).toContain("YYYY-MM-DD");

    const due = harness(db);
    expect(await due.run({ kind: "application-due", today: "2026-11-30" })).toBe(0);
    const listed = JSON.parse(due.stdout());
    expect(listed.map((a: { company: string; followUpOn: string; overdue: boolean }) => [a.company, a.followUpOn, a.overdue])).toEqual([
      ["Acme", "2026-11-29", true],
    ]);
    expect(listed[0]).not.toHaveProperty("jobDescription");

    await harness(db).run({ kind: "application-follow-up", id, followUpOn: null });
    const none = harness(db);
    await none.run({ kind: "application-due", today: "2026-11-30" });
    expect(JSON.parse(none.stdout())).toEqual([]);
  });

  it("removes a status change recorded by mistake, by the id `show` prints", async () => {
    const id = await recordAcme();
    await harness(db).run({ kind: "application-status", id, status: "screening", changedOn: "2026-11-10" });
    await harness(db).run({ kind: "application-status", id, status: "rejected", changedOn: "2026-11-12" });
    const mistake = (await show(id)).history[2];

    const cli = harness(db);
    expect(await cli.run({ kind: "application-remove-status", id, changeId: mistake.id })).toBe(0);
    expect(JSON.parse(cli.stdout())).toMatchObject({ id, status: "screening" });
    expect((await show(id)).history).toHaveLength(2);

    const again = harness(db);
    expect(await again.run({ kind: "application-remove-status", id, changeId: mistake.id })).toBe(1);
    expect(again.stderr()).toContain(`no status change with id ${mistake.id}`);
  });

  it("replaces an application's notes from stdin", async () => {
    const id = await recordAcme();

    expect(await harness(db, "Hiring manager: Jane\n").run({ kind: "application-notes", id })).toBe(0);
    expect((await show(id)).notes).toBe("Hiring manager: Jane");
  });
});

describe("cover-letter", () => {
  afterAll(closePdfRenderer);

  const letter = {
    recipient: { name: "Jane Doe", company: "Acme" },
    greeting: "Dear Jane,",
    paragraphs: ["I build LLM applications.", "I would like to build them at Acme."],
    signOff: "Kind regards,",
  };

  function recordApplication(): number {
    return createApplication(db, { company: "Acme", position: "AI Engineer", channel: "Wellfound", appliedOn: "2026-11-30", cvVersionId: 1 }).id;
  }

  it("creates a cover letter from JSON on stdin and exports it back unchanged", async () => {
    const id = recordApplication();
    const create = harness(db, JSON.stringify(letter));
    expect(await create.run({ kind: "cover-letter-create", applicationId: id, replace: false })).toBe(0);
    expect(JSON.parse(create.stdout())).toEqual(letter);

    const exported = harness(db);
    expect(await exported.run({ kind: "cover-letter-export", applicationId: id })).toBe(0);
    expect(JSON.parse(exported.stdout())).toEqual(letter);
  });

  it("reads the letter from a file and exports it to one", async () => {
    const id = recordApplication();
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, "in.json"), JSON.stringify(letter));
    expect(await harness(db).run({ kind: "cover-letter-create", applicationId: id, file: path.join(dir, "in.json"), replace: false })).toBe(0);

    const out = path.join(dir, "out.json");
    const cli = harness(db);
    expect(await cli.run({ kind: "cover-letter-export", applicationId: id, out })).toBe(0);
    expect(JSON.parse(fs.readFileSync(out, "utf8"))).toEqual(letter);
    expect(cli.stdout()).toBe("");
  });

  it("names each invalid field and saves nothing", async () => {
    const id = recordApplication();
    const cli = harness(db, JSON.stringify({ ...letter, recipient: {}, paragraphs: [] }));
    expect(await cli.run({ kind: "cover-letter-create", applicationId: id, replace: false })).toBe(1);
    expect(cli.stderr()).toMatch(/recipient\.company: .+/);
    expect(cli.stderr()).toMatch(/paragraphs: .+/);
    expect(await harness(db).run({ kind: "cover-letter-export", applicationId: id })).toBe(1);
  });

  it("keeps an existing letter unless told to replace it", async () => {
    const id = recordApplication();
    await harness(db, JSON.stringify(letter)).run({ kind: "cover-letter-create", applicationId: id, replace: false });
    const changed = JSON.stringify({ ...letter, greeting: "Hello," });

    const refused = harness(db, changed);
    expect(await refused.run({ kind: "cover-letter-create", applicationId: id, replace: false })).toBe(1);
    expect(refused.stderr()).toContain("--replace");

    expect(await harness(db, changed).run({ kind: "cover-letter-create", applicationId: id, replace: true })).toBe(0);
    const exported = harness(db);
    await exported.run({ kind: "cover-letter-export", applicationId: id });
    expect(JSON.parse(exported.stdout()).greeting).toBe("Hello,");
  });

  it("reports an unknown application, or one with no letter yet", async () => {
    const unknown = harness(db, JSON.stringify(letter));
    expect(await unknown.run({ kind: "cover-letter-create", applicationId: 9, replace: false })).toBe(1);
    expect(unknown.stderr()).toContain("No application with id 9");

    const id = recordApplication();
    const none = harness(db);
    expect(await none.run({ kind: "cover-letter-export", applicationId: id })).toBe(1);
    expect(none.stderr()).toContain(`Application ${id} has no cover letter`);
  });

  it("exports the letter to a PDF named for the sender and company", async () => {
    const id = recordApplication();
    await harness(db, JSON.stringify(letter)).run({ kind: "cover-letter-create", applicationId: id, replace: false });
    const file = path.join(tempDir(), "letter.pdf");
    const cli = harness(db);
    expect(await cli.run({ kind: "cover-letter-pdf", applicationId: id, out: file })).toBe(0);
    expect((await getDocumentProxy(new Uint8Array(fs.readFileSync(file)))).numPages).toBe(1);
    expect(cli.stdout()).toContain(`Wrote ${file} (1 page)`);
  });
});

describe("backup", () => {
  it("prints every table as JSON, or writes it to a file", async () => {
    createApplication(db, { company: "Acme", position: "AI Engineer", channel: "Wellfound", appliedOn: "2026-11-02" });
    const cli = harness(db);
    expect(await cli.run({ kind: "backup" })).toBe(0);
    const backup = JSON.parse(cli.stdout());
    expect(backup.tables.applications).toHaveLength(1);
    expect(backup.tables).toHaveProperty("cover_letters");

    const out = path.join(tempDir(), "backup.json");
    const toFile = harness(db);
    expect(await toFile.run({ kind: "backup", out })).toBe(0);
    expect(JSON.parse(fs.readFileSync(out, "utf8")).tables.applications).toHaveLength(1);
    expect(toFile.stdout()).toBe("");
  });
});

describe("help and usage errors", () => {
  it("documents every command and option in the help output", async () => {
    const cli = harness(db);
    expect(await cli.run({ kind: "help" })).toBe(0);
    for (const text of ["list", "--json", "export", "create", "--name", "--file", "--parent", "--target-role", "pdf", "--out", "ats", "--job",
      "application create", "--company", "--position", "--channel", "--url", "--date", "--cv", "application show", "application list",
      "--status", "application status", "application remove-status", "--note", "application follow-up", "--clear", "application notes", "application due",
      "screening", "ghosted",

      "backup", "cover-letter create", "--replace", "cover-letter export", "cover-letter pdf"]) {
      expect(cli.stdout()).toContain(text);
    }
  });

  it("shows a CV record example that create accepts as is", async () => {
    const help = harness(db);
    await help.run({ kind: "help" });
    expect(help.stdout()).toContain('"kind": "experience"');

    const cli = harness(db, CV_RECORD_EXAMPLE);
    expect(await cli.run({ kind: "create", name: "From the help" })).toBe(0);
    const { id } = JSON.parse(cli.stdout());
    expect(getCvVersion(db, id)!.cv.sections.map((s) => s.kind)).toEqual(["summary", "experience", "education", "projects", "skills", "list", "languages"]);
  });

  it("shows a cover letter example that cover-letter create accepts as is", async () => {
    const help = harness(db);
    await help.run({ kind: "help" });
    expect(help.stdout()).toContain(COVER_LETTER_EXAMPLE);

    const id = createApplication(db, { company: "Acme", position: "AI Engineer", channel: "Wellfound", appliedOn: "2026-11-30" }).id;
    expect(await harness(db, COVER_LETTER_EXAMPLE).run({ kind: "cover-letter-create", applicationId: id, replace: false })).toBe(0);
  });

  it("explains a usage mistake and points at the help, with exit code 2", async () => {
    const cli = harness(db);
    expect(await cli.run({ kind: "usage-error", message: "Unknown command \"x\"." })).toBe(2);
    expect(cli.stderr()).toContain("Unknown command \"x\".");
    expect(cli.stderr()).toContain("yarn cv --help");
  });
});

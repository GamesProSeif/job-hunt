import { describe, expect, it } from "vitest";
import { parseCvArgs } from "./cv-args";

describe("parseCvArgs", () => {
  it("parses backup, to stdout or a file", () => {
    expect(parseCvArgs(["backup"])).toEqual({ kind: "backup" });
    expect(parseCvArgs(["backup", "--out", "backup.json"])).toEqual({ kind: "backup", out: "backup.json" });
  });

  it("parses list, export and pdf commands", () => {
    expect(parseCvArgs(["list"])).toEqual({ kind: "list", json: false });
    expect(parseCvArgs(["list", "--json"])).toEqual({ kind: "list", json: true });
    expect(parseCvArgs(["export", "3"])).toEqual({ kind: "export", id: 3 });
    expect(parseCvArgs(["export", "3", "--out", "cv.json"])).toEqual({ kind: "export", id: 3, out: "cv.json" });
    expect(parseCvArgs(["pdf", "2", "-o", "x.pdf"])).toEqual({ kind: "pdf", id: 2, out: "x.pdf" });
  });

  it("parses create with the CV from a file or stdin, and optional parent and target role", () => {
    expect(parseCvArgs(["create", "--name", "CV 4.1 - Acme"])).toEqual({ kind: "create", name: "CV 4.1 - Acme" });
    expect(
      parseCvArgs(["create", "--name", "Acme", "--file", "cv.json", "--parent", "1", "--target-role", "AI Engineer"]),
    ).toEqual({ kind: "create", name: "Acme", file: "cv.json", parentId: 1, targetRole: "AI Engineer" });
    expect(parseCvArgs(["create", "--name", "Acme", "-"])).toEqual({ kind: "create", name: "Acme" });
  });

  it("parses create from the master profile, which takes no CV and no parent", () => {
    expect(parseCvArgs(["create", "--from-profile", "--name", "Acme", "--target-role", "AI Engineer"])).toEqual({
      kind: "create",
      name: "Acme",
      fromProfile: true,
      targetRole: "AI Engineer",
    });
    expect(parseCvArgs(["create", "--from-profile", "--name", "Acme", "--parent", "1"])).toMatchObject({ kind: "usage-error" });
    expect(parseCvArgs(["create", "--from-profile", "--name", "Acme", "--file", "cv.json"])).toMatchObject({ kind: "usage-error" });
  });

  it("parses profile show and set", () => {
    expect(parseCvArgs(["profile", "show"])).toEqual({ kind: "profile-show" });
    expect(parseCvArgs(["profile", "show", "--out", "profile.json"])).toEqual({ kind: "profile-show", out: "profile.json" });
    expect(parseCvArgs(["profile", "set"])).toEqual({ kind: "profile-set" });
    expect(parseCvArgs(["profile", "set", "-"])).toEqual({ kind: "profile-set" });
    expect(parseCvArgs(["profile", "set", "--file", "profile.json"])).toEqual({ kind: "profile-set", file: "profile.json" });
    expect(parseCvArgs(["profile"])).toMatchObject({ kind: "usage-error", message: expect.stringContaining("show") });
    expect(parseCvArgs(["profile", "delete"])).toMatchObject({ kind: "usage-error", message: expect.stringContaining("delete") });
  });

  it("parses ats with an optional job description from a file or stdin", () => {
    expect(parseCvArgs(["ats", "2"])).toEqual({ kind: "ats", id: 2 });
    expect(parseCvArgs(["ats", "2", "--job", "jd.txt"])).toEqual({ kind: "ats", id: 2, job: { file: "jd.txt" } });
    expect(parseCvArgs(["ats", "2", "--job", "-"])).toEqual({ kind: "ats", id: 2, job: "stdin" });
    expect(parseCvArgs(["ats"])).toMatchObject({ kind: "usage-error", message: expect.stringContaining("id") });
    expect(parseCvArgs(["ats", "2", "--job"])).toMatchObject({ kind: "usage-error", message: expect.stringContaining("--job") });
  });

  it("explains usage mistakes instead of guessing", () => {
    expect(parseCvArgs(["create"])).toMatchObject({ kind: "usage-error", message: expect.stringContaining("--name") });
    expect(parseCvArgs(["create", "--name", "  "])).toMatchObject({ kind: "usage-error" });
    expect(parseCvArgs(["create", "--name", "A", "--parent", "x"])).toMatchObject({ kind: "usage-error", message: expect.stringContaining("x") });
    expect(parseCvArgs(["export"])).toMatchObject({ kind: "usage-error", message: expect.stringContaining("id") });
    expect(parseCvArgs(["export", "abc"])).toMatchObject({ kind: "usage-error", message: expect.stringContaining("abc") });
    expect(parseCvArgs(["list", "--bogus"])).toMatchObject({ kind: "usage-error", message: expect.stringContaining("--bogus") });
    expect(parseCvArgs(["frobnicate"])).toMatchObject({ kind: "usage-error", message: expect.stringContaining("frobnicate") });
  });

  it("parses application create, with the job description from a file or stdin", () => {
    expect(
      parseCvArgs([
        "application", "create", "--company", "Acme", "--position", "AI Engineer", "--channel", "Wellfound",
        "--url", "https://acme.example/jobs/42", "--date", "2026-11-30", "--cv", "3", "--job", "jd.txt",
      ]),
    ).toEqual({
      kind: "application-create",
      application: {
        company: "Acme",
        position: "AI Engineer",
        channel: "Wellfound",
        postingUrl: "https://acme.example/jobs/42",
        appliedOn: "2026-11-30",
        cvVersionId: 3,
      },
      job: { file: "jd.txt" },
    });
    expect(parseCvArgs(["application", "create", "--company", "A", "--position", "P", "--channel", "C", "--job", "-"])).toEqual({
      kind: "application-create",
      application: { company: "A", position: "P", channel: "C" },
      job: "stdin",
    });
  });

  it("parses application show and list", () => {
    expect(parseCvArgs(["application", "show", "4"])).toEqual({ kind: "application-show", id: 4 });
    expect(parseCvArgs(["application", "list"])).toEqual({ kind: "application-list" });
    expect(parseCvArgs(["application", "list", "--status", "interview"])).toEqual({ kind: "application-list", status: "interview" });
    expect(parseCvArgs(["application", "list", "--status", "draft"])).toEqual({ kind: "application-list", draft: true });
    expect(parseCvArgs(["application", "submit", "4"])).toEqual({ kind: "application-submit", id: 4 });
    expect(parseCvArgs(["application", "list", "--archived"])).toEqual({ kind: "application-list", archived: true });
    expect(parseCvArgs(["application", "archive", "4"])).toEqual({ kind: "application-archive", id: 4, archived: true });
    expect(parseCvArgs(["application", "archive", "4", "--undo"])).toEqual({ kind: "application-archive", id: 4, archived: false });
    expect(parseCvArgs(["application", "submit", "4", "--date", "2026-12-01"])).toEqual({
      kind: "application-submit",
      id: 4,
      appliedOn: "2026-12-01",
    });
  });

  it("parses the pipeline commands: status, follow-up, notes and due", () => {
    expect(parseCvArgs(["application", "status", "4", "interview"])).toEqual({ kind: "application-status", id: 4, status: "interview" });
    expect(parseCvArgs(["application", "status", "4", "screening", "--date", "2026-11-10", "--note", "Call booked"])).toEqual({
      kind: "application-status",
      id: 4,
      status: "screening",
      changedOn: "2026-11-10",
      note: "Call booked",
    });
    expect(parseCvArgs(["application", "follow-up", "4", "2026-12-07"])).toEqual({
      kind: "application-follow-up",
      id: 4,
      followUpOn: "2026-12-07",
    });
    expect(parseCvArgs(["application", "follow-up", "4", "--clear"])).toEqual({ kind: "application-follow-up", id: 4, followUpOn: null });
    expect(parseCvArgs(["application", "notes", "4"])).toEqual({ kind: "application-notes", id: 4 });
    expect(parseCvArgs(["application", "notes", "4", "--file", "notes.md"])).toEqual({ kind: "application-notes", id: 4, file: "notes.md" });
    expect(parseCvArgs(["application", "remove-status", "4", "7"])).toEqual({ kind: "application-remove-status", id: 4, changeId: 7 });
    expect(parseCvArgs(["application", "remove-status", "4"])).toMatchObject({ kind: "usage-error", message: expect.stringContaining("status change id") });
    expect(parseCvArgs(["application", "due"])).toEqual({ kind: "application-due" });
    expect(parseCvArgs(["application", "due", "--date", "2026-12-01"])).toEqual({ kind: "application-due", today: "2026-12-01" });
  });

  it("explains pipeline command mistakes", () => {
    const error = (args: string[], text: string) =>
      expect(parseCvArgs(["application", ...args])).toMatchObject({ kind: "usage-error", message: expect.stringContaining(text) });
    error(["status", "4"], "status");
    error(["status"], "application id");
    error(["follow-up", "4"], "--clear");
    error(["follow-up", "4", "2026-12-07", "--clear"], "--clear");
    error(["notes", "x"], "x");
    error(["list", "--status", "hired"], "hired");
    error(["due", "--date", "2026-1-5"], "2026-1-5");
  });

  it("explains application usage mistakes", () => {
    expect(parseCvArgs(["application"])).toMatchObject({ kind: "usage-error", message: expect.stringContaining("create, show, list") });
    expect(parseCvArgs(["application", "apply"])).toMatchObject({ kind: "usage-error", message: expect.stringContaining("apply") });
    expect(parseCvArgs(["application", "show"])).toMatchObject({ kind: "usage-error", message: expect.stringContaining("application id") });
    expect(parseCvArgs(["application", "show", "x"])).toMatchObject({ kind: "usage-error", message: expect.stringContaining("x") });
    expect(parseCvArgs(["application", "create", "--company", "A"])).toMatchObject({
      kind: "usage-error",
      message: expect.stringContaining("--position"),
    });
    expect(parseCvArgs(["application", "create", "--company", "A", "--position", "P", "--channel", "C", "--cv", "two"])).toMatchObject({
      kind: "usage-error",
      message: expect.stringContaining("two"),
    });
  });

  it("parses cover-letter create, export and pdf for an application", () => {
    expect(parseCvArgs(["cover-letter", "create", "3"])).toEqual({ kind: "cover-letter-create", applicationId: 3, replace: false });
    expect(parseCvArgs(["cover-letter", "create", "3", "--file", "letter.json", "--replace"])).toEqual({
      kind: "cover-letter-create",
      applicationId: 3,
      file: "letter.json",
      replace: true,
    });
    expect(parseCvArgs(["cover-letter", "create", "3", "-f", "-"])).toEqual({ kind: "cover-letter-create", applicationId: 3, replace: false });
    expect(parseCvArgs(["cover-letter", "export", "3"])).toEqual({ kind: "cover-letter-export", applicationId: 3 });
    expect(parseCvArgs(["cover-letter", "export", "3", "-o", "l.json"])).toEqual({ kind: "cover-letter-export", applicationId: 3, out: "l.json" });
    expect(parseCvArgs(["cover-letter", "pdf", "3", "--out", "l.pdf"])).toEqual({ kind: "cover-letter-pdf", applicationId: 3, out: "l.pdf" });
  });

  it("explains cover-letter usage mistakes", () => {
    expect(parseCvArgs(["cover-letter"])).toMatchObject({ kind: "usage-error", message: expect.stringContaining("create, export or pdf") });
    expect(parseCvArgs(["cover-letter", "write", "3"])).toMatchObject({ kind: "usage-error", message: expect.stringContaining("write") });
    expect(parseCvArgs(["cover-letter", "export"])).toMatchObject({ kind: "usage-error", message: expect.stringContaining("application id") });
    expect(parseCvArgs(["cover-letter", "pdf", "x"])).toMatchObject({ kind: "usage-error", message: expect.stringContaining("x") });
    expect(parseCvArgs(["cover-letter", "create", "3", "4"])).toMatchObject({ kind: "usage-error", message: expect.stringContaining("one application id") });
  });

  it("asks for help with no command, `help`, or --help on any command", () => {
    expect(parseCvArgs([])).toEqual({ kind: "help" });
    expect(parseCvArgs(["help"])).toEqual({ kind: "help" });
    expect(parseCvArgs(["--help"])).toEqual({ kind: "help" });
    expect(parseCvArgs(["create", "-h"])).toEqual({ kind: "help" });
  });
});

describe("parseCvArgs tailor", () => {
  it("parses show, check, save and ai-ats with their options", () => {
    expect(parseCvArgs(["tailor", "show", "4"])).toEqual({ kind: "tailor-show", applicationId: 4 });
    expect(parseCvArgs(["tailor", "show", "4", "--from", "2"])).toEqual({ kind: "tailor-show", applicationId: 4, fromId: 2 });
    expect(parseCvArgs(["tailor", "check", "4", "--file", "draft.json"])).toEqual({ kind: "tailor-check", applicationId: 4, file: "draft.json" });
    expect(parseCvArgs(["tailor", "check", "4", "-"])).toEqual({ kind: "tailor-check", applicationId: 4 });
    expect(
      parseCvArgs(["tailor", "save", "4", "--from", "1", "--name", "CV 4.1 - Acme", "--target-role", "AI Engineer", "-f", "cv.json"]),
    ).toEqual({ kind: "tailor-save", applicationId: 4, fromId: 1, name: "CV 4.1 - Acme", targetRole: "AI Engineer", file: "cv.json" });
    expect(parseCvArgs(["tailor", "save", "4"])).toEqual({ kind: "tailor-save", applicationId: 4 });
    expect(parseCvArgs(["tailor", "ai-ats", "4", "--version", "7"])).toEqual({ kind: "tailor-ai-ats", applicationId: 4, versionId: 7 });
  });

  it("explains tailor usage mistakes", () => {
    expect(parseCvArgs(["tailor"])).toMatchObject({ kind: "usage-error", message: expect.stringContaining("show, check, save or ai-ats") });
    expect(parseCvArgs(["tailor", "bogus"])).toMatchObject({ kind: "usage-error", message: expect.stringContaining("bogus") });
    expect(parseCvArgs(["tailor", "show"])).toMatchObject({ kind: "usage-error", message: expect.stringContaining("application id") });
    expect(parseCvArgs(["tailor", "save", "4", "--from", "x"])).toMatchObject({ kind: "usage-error", message: expect.stringContaining("x") });
    expect(parseCvArgs(["tailor", "save", "4", "--name", " "])).toMatchObject({ kind: "usage-error", message: expect.stringContaining("--name") });
    expect(parseCvArgs(["tailor", "show", "4", "5"])).toMatchObject({ kind: "usage-error" });
  });
});

import { beforeEach, describe, expect, it } from "vitest";
import { createSampleCvVersion } from "@/cv/test-fixtures";
import { openDb, type Db } from "@/db/client";
import { CvVersionNotFoundError, duplicateCvVersion, isCvVersionInUse } from "@/cv/manage-versions";
import {
  ApplicationNotFoundError,
  ApplicationValidationError,
  createApplication,
  getApplication,
  listApplicationChannels,
  listApplications,
  NotADraftError,
  parseApplicationQuery,
  setApplicationArchived,
  submitApplication,
  todayIsoDate,
  updateApplication,
  type ApplicationInput,
} from "./applications";
import { recordStatusChange } from "./pipeline";

let db: Db;
beforeEach(() => {
  db = openDb(":memory:");
  createSampleCvVersion(db);
});

const acme: ApplicationInput = {
  company: "Acme",
  position: "AI Engineer",
  postingUrl: "https://acme.example/jobs/42",
  channel: "Wellfound",
  appliedOn: "2026-11-30",
  jobDescription: "Build LLM features in TypeScript and Python.",
  cvVersionId: 1,
};

describe("recording an application", () => {
  it("stores every field and reads it back with its CV version", () => {
    const created = createApplication(db, acme);

    const read = getApplication(db, created.id);
    expect(read).toMatchObject({ ...acme, id: created.id, cvVersion: { id: 1, name: "Sample CV" } });
    expect(read?.createdAt).toBeInstanceOf(Date);
  });

  it("trims text, treats a blank posting URL as none, and allows no CV version", () => {
    const created = createApplication(db, {
      ...acme,
      company: "  Acme  ",
      position: " AI Engineer ",
      channel: " Wellfound ",
      postingUrl: "  ",
      cvVersionId: null,
    });

    expect(getApplication(db, created.id)).toMatchObject({
      company: "Acme",
      position: "AI Engineer",
      channel: "Wellfound",
      postingUrl: null,
      cvVersionId: null,
      cvVersion: null,
    });
  });

  it("rejects missing fields, a bad URL and an impossible date, naming each field, and saves nothing", () => {
    const attempt = () =>
      createApplication(db, { ...acme, company: " ", position: "", postingUrl: "acme jobs", appliedOn: "2026-02-30" });

    expect(attempt).toThrow(ApplicationValidationError);
    try {
      attempt();
    } catch (error) {
      expect((error as ApplicationValidationError).issues.map((i) => i.field).sort()).toEqual([
        "appliedOn",
        "company",
        "position",
        "postingUrl",
      ]);
    }
    expect(getApplication(db, 1)).toBeUndefined();
  });

  it("refuses a CV version that does not exist", () => {
    expect(() => createApplication(db, { ...acme, cvVersionId: 999 })).toThrow(CvVersionNotFoundError);
  });
});

describe("an application that does not exist", () => {
  it("reads as undefined", () => {
    expect(getApplication(db, 7)).toBeUndefined();
  });
});

describe("editing an application", () => {
  it("replaces its fields, keeping its id and created date", () => {
    const created = createApplication(db, acme);
    const tailored = duplicateCvVersion(db, 1);

    updateApplication(db, created.id, { ...acme, position: "Senior AI Engineer", jobDescription: "", cvVersionId: tailored.id });

    expect(getApplication(db, created.id)).toMatchObject({
      id: created.id,
      position: "Senior AI Engineer",
      jobDescription: "",
      cvVersion: { id: tailored.id, name: "Sample CV (copy)" },
      createdAt: created.createdAt,
    });
  });

  it("locks the newly linked CV version and keeps the previous one locked, since it was sent", () => {
    const created = createApplication(db, acme);
    const tailored = duplicateCvVersion(db, 1);

    updateApplication(db, created.id, { ...acme, cvVersionId: tailored.id });
    expect(isCvVersionInUse(db, tailored.id)).toBe(true);

    updateApplication(db, created.id, { ...acme, cvVersionId: null });
    expect(isCvVersionInUse(db, 1)).toBe(true);
    expect(isCvVersionInUse(db, tailored.id)).toBe(true);
  });

  it("does not lock a CV version when the edit is rejected", () => {
    const created = createApplication(db, { ...acme, cvVersionId: null });
    const tailored = duplicateCvVersion(db, 1);

    expect(() => updateApplication(db, created.id, { ...acme, company: "", cvVersionId: tailored.id })).toThrow(ApplicationValidationError);
    expect(() => updateApplication(db, 99, { ...acme, cvVersionId: tailored.id })).toThrow(ApplicationNotFoundError);
    expect(isCvVersionInUse(db, tailored.id)).toBe(false);
  });

  it("validates like recording does and leaves the application unchanged on failure", () => {
    const created = createApplication(db, acme);

    expect(() => updateApplication(db, created.id, { ...acme, company: "" })).toThrow(ApplicationValidationError);
    expect(() => updateApplication(db, created.id, { ...acme, cvVersionId: 999 })).toThrow(CvVersionNotFoundError);
    expect(getApplication(db, created.id)).toMatchObject({ company: "Acme", cvVersionId: 1 });
  });

  it("fails for an application that does not exist", () => {
    expect(() => updateApplication(db, 7, acme)).toThrow(ApplicationNotFoundError);
  });
});

describe("the applications list", () => {
  function record(company: string, channel: string, appliedOn: string, position = "AI Engineer") {
    return createApplication(db, { ...acme, company, channel, appliedOn, position });
  }
  const companies = (query: Parameters<typeof listApplications>[1] = {}) => listApplications(db, query).map((a) => a.company);

  beforeEach(() => {
    record("Acme", "Wellfound", "2026-11-02");
    record("Globex", "HN Who is hiring", "2026-11-20", "Full-Stack Engineer");
    record("acme labs", "Wellfound", "2026-11-10");
    record("Initech", "Referral", "2026-11-20");
  });

  it("shows the most recent applications first, with each one's CV version", () => {
    expect(companies()).toEqual(["Initech", "Globex", "acme labs", "Acme"]);
    expect(listApplications(db, {})[0]).toMatchObject({ position: "AI Engineer", cvVersion: { id: 1, name: "Sample CV" } });
  });

  it("filters by company (any part, any case), channel and a date range, combined", () => {
    expect(companies({ company: "ACME" })).toEqual(["acme labs", "Acme"]);
    expect(companies({ channel: "Wellfound" })).toEqual(["acme labs", "Acme"]);
    expect(companies({ from: "2026-11-10", to: "2026-11-20" })).toEqual(["Initech", "Globex", "acme labs"]);
    expect(companies({ from: "2026-11-11" })).toEqual(["Initech", "Globex"]);
    expect(companies({ company: "acme", channel: "Wellfound", to: "2026-11-05" })).toEqual(["Acme"]);
    expect(companies({ company: "%" })).toEqual([]);
  });

  it("sorts by company, position, channel or date, either way", () => {
    expect(companies({ sort: "company", order: "asc" })).toEqual(["Acme", "acme labs", "Globex", "Initech"]);
    expect(companies({ sort: "company", order: "desc" })).toEqual(["Initech", "Globex", "acme labs", "Acme"]);
    expect(companies({ sort: "channel", order: "asc" })).toEqual(["Globex", "Initech", "acme labs", "Acme"]);
    expect(companies({ sort: "position", order: "asc" })[0]).toBe("Initech");
    expect(companies({ sort: "appliedOn", order: "asc" })).toEqual(["Acme", "acme labs", "Globex", "Initech"]);
  });

  it("offers the channels already used, for the channel filter, ignoring case", () => {
    record("Umbrella", "wellfound", "2026-11-21");

    expect(listApplicationChannels(db)).toEqual(["HN Who is hiring", "Referral", "Wellfound"]);
    expect(companies({ channel: "Wellfound" })).toEqual(["Umbrella", "acme labs", "Acme"]);
  });

  it("filters by pipeline status", () => {
    const globex = listApplications(db, { company: "Globex" })[0].id;
    const initech = listApplications(db, { company: "Initech" })[0].id;
    recordStatusChange(db, globex, { status: "interview", changedOn: "2026-11-25" });
    recordStatusChange(db, initech, { status: "rejected", changedOn: "2026-11-25" });

    expect(companies({ status: "interview" })).toEqual(["Globex"]);
    expect(companies({ status: "applied" })).toEqual(["acme labs", "Acme"]);
    expect(companies({ status: "offer" })).toEqual([]);
    expect(listApplications(db, { status: "interview" })[0].status).toBe("interview");
  });

  it("sorts text A to Z and dates newest first when no order is given", () => {
    expect(companies({ sort: "company" })).toEqual(["Acme", "acme labs", "Globex", "Initech"]);
    expect(companies({ sort: "appliedOn" })).toEqual(["Initech", "Globex", "acme labs", "Acme"]);
  });
});

describe("a draft application", () => {
  it("does not lock its CV version until it is submitted, which sets the date applied and locks it", () => {
    const draft = createApplication(db, { ...acme, appliedOn: "2026-11-20" }, { draft: true });
    expect(getApplication(db, draft.id)).toMatchObject({ draft: true, appliedOn: "2026-11-20" });
    expect(isCvVersionInUse(db, 1)).toBe(false);

    submitApplication(db, draft.id, "2026-11-30");

    expect(getApplication(db, draft.id)).toMatchObject({ draft: false, appliedOn: "2026-11-30", status: "applied" });
    expect(isCvVersionInUse(db, 1)).toBe(true);
  });

  it("can be edited, and still leaves its CV version unlocked", () => {
    const draft = createApplication(db, { ...acme, cvVersionId: null }, { draft: true });

    updateApplication(db, draft.id, { ...acme, position: "Senior AI Engineer" });

    expect(getApplication(db, draft.id)).toMatchObject({ draft: true, position: "Senior AI Engineer", cvVersionId: 1 });
    expect(isCvVersionInUse(db, 1)).toBe(false);
  });

  it("is submitted only once, on a real date", () => {
    const draft = createApplication(db, acme, { draft: true });
    expect(() => submitApplication(db, draft.id, "2026-02-30")).toThrow(ApplicationValidationError);

    submitApplication(db, draft.id, "2026-11-30");

    expect(() => submitApplication(db, draft.id, "2026-12-01")).toThrow(NotADraftError);
    expect(() => submitApplication(db, 999, "2026-12-01")).toThrow(ApplicationNotFoundError);
  });

  it("is listed alongside submitted applications; the list can show only drafts, and a status filter leaves drafts out", () => {
    createApplication(db, acme);
    createApplication(db, { ...acme, company: "Globex" }, { draft: true });

    expect(listApplications(db, {}).map((a) => a.company)).toEqual(["Globex", "Acme"]);
    expect(listApplications(db, { draft: true }).map((a) => a.company)).toEqual(["Globex"]);
    expect(listApplications(db, { draft: false }).map((a) => a.company)).toEqual(["Acme"]);
    expect(parseApplicationQuery({ status: "draft" })).toEqual({ draft: true });
    expect(listApplications(db, { status: "applied" }).map((a) => a.company)).toEqual(["Acme"]);
  });
});

describe("archiving an application", () => {
  it("hides it from the list, which can show the archived ones instead, until it is unarchived", () => {
    const acmeApp = createApplication(db, acme);
    createApplication(db, { ...acme, company: "Globex" });

    setApplicationArchived(db, acmeApp.id, true);

    expect(getApplication(db, acmeApp.id)?.archivedAt).toBeInstanceOf(Date);
    expect(listApplications(db, {}).map((a) => a.company)).toEqual(["Globex"]);
    expect(listApplications(db, { archived: true }).map((a) => a.company)).toEqual(["Acme"]);

    setApplicationArchived(db, acmeApp.id, false);

    expect(getApplication(db, acmeApp.id)?.archivedAt).toBeNull();
    expect(listApplications(db, {}).map((a) => a.company)).toEqual(["Globex", "Acme"]);
  });

  it("works on drafts too, and fails for an application that does not exist", () => {
    const draft = createApplication(db, acme, { draft: true });
    setApplicationArchived(db, draft.id, true);
    expect(listApplications(db, { archived: true, draft: true }).map((a) => a.id)).toEqual([draft.id]);

    expect(() => setApplicationArchived(db, 999, true)).toThrow(ApplicationNotFoundError);
  });

  it("is read from the URL as archived=1", () => {
    expect(parseApplicationQuery({ archived: "1" })).toEqual({ archived: true });
    expect(parseApplicationQuery({ archived: "yes" })).toEqual({});
  });
});

describe("reading the list's filters and sort from a URL", () => {
  it("keeps valid values and drops blank or unknown ones", () => {
    expect(
      parseApplicationQuery({ company: " acme ", channel: "Wellfound", from: "2026-11-01", to: "", sort: "company", order: "asc" }),
    ).toEqual({ company: "acme", channel: "Wellfound", from: "2026-11-01", sort: "company", order: "asc" });
    expect(parseApplicationQuery({ company: ["a", "b"], from: "yesterday", sort: "salary", order: "sideways" })).toEqual({ company: "a" });
    expect(parseApplicationQuery({})).toEqual({});
    expect(parseApplicationQuery({ status: "interview" })).toEqual({ status: "interview" });
    expect(parseApplicationQuery({ status: "hired" })).toEqual({});
  });
});

describe("the default date applied", () => {
  it("is the local calendar date, zero-padded", () => {
    expect(todayIsoDate(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });
});

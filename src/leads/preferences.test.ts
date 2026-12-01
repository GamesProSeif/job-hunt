import { beforeEach, describe, expect, it } from "vitest";
import { createSampleCvVersion } from "@/cv/test-fixtures";
import { sampleSearchPreferences } from "./test-fixtures";
import { openDb, type Db } from "@/db/client";
import { CvVersionNotFoundError } from "@/cv/manage-versions";
import { DEFAULT_SEARCH_PREFERENCES, getSearchPreferences, saveSearchPreferences, SearchPreferencesValidationError } from "./preferences";

let db: Db;
beforeEach(() => {
  db = openDb(":memory:");
  createSampleCvVersion(db);
});

describe("search preferences", () => {
  it("are the defaults until saved", () => {
    expect(getSearchPreferences(db)).toEqual(DEFAULT_SEARCH_PREFERENCES);
  });

  it("default to nothing personal: no roles, no remote scopes, the system's time zone", () => {
    expect(DEFAULT_SEARCH_PREFERENCES).toEqual({
      targetRoles: [],
      remoteScopes: [],
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      minSalaryUsd: null,
      excludedCompanies: [],
      baseCvVersionId: null,
    });
  });

  it("save and read back, trimmed, with blank and repeated list entries dropped", () => {
    saveSearchPreferences(db, {
      targetRoles: [" AI Engineer ", "", "Full-Stack Engineer", "ai engineer"],
      remoteScopes: ["emea", "gulf"],
      timezone: " Europe/Berlin ",
      minSalaryUsd: 60000,
      excludedCompanies: ["Globex", " "],
      baseCvVersionId: 1,
    });

    expect(getSearchPreferences(db)).toEqual({
      targetRoles: ["AI Engineer", "Full-Stack Engineer"],
      remoteScopes: ["emea", "gulf"],
      timezone: "Europe/Berlin",
      minSalaryUsd: 60000,
      excludedCompanies: ["Globex"],
      baseCvVersionId: 1,
    });
  });

  it("replace the previous preferences on a second save", () => {
    saveSearchPreferences(db, { ...sampleSearchPreferences, minSalaryUsd: 60000 });
    saveSearchPreferences(db, { ...sampleSearchPreferences, minSalaryUsd: null, timezone: "Asia/Dubai" });

    expect(getSearchPreferences(db)).toMatchObject({ minSalaryUsd: null, timezone: "Asia/Dubai" });
  });

  it("reject invalid fields, naming each, and save nothing", () => {
    const save = () =>
      saveSearchPreferences(db, {
        ...DEFAULT_SEARCH_PREFERENCES,
        targetRoles: [" "],
        remoteScopes: [],
        timezone: "Mars/Olympus",
        minSalaryUsd: -5,
      });

    expect(save).toThrow(SearchPreferencesValidationError);
    try {
      save();
    } catch (error) {
      expect((error as SearchPreferencesValidationError).issues.map((issue) => issue.field)).toEqual([
        "targetRoles",
        "remoteScopes",
        "timezone",
        "minSalaryUsd",
      ]);
    }
    expect(getSearchPreferences(db)).toEqual(DEFAULT_SEARCH_PREFERENCES);
  });

  it("reject a base CV version id that is not a whole number", () => {
    expect(() => saveSearchPreferences(db, { ...sampleSearchPreferences, baseCvVersionId: Number.NaN })).toThrow(
      "baseCvVersionId: Pick an existing CV version.",
    );
  });

  it("reject a base CV version that does not exist", () => {
    expect(() => saveSearchPreferences(db, { ...sampleSearchPreferences, baseCvVersionId: 99 })).toThrow(CvVersionNotFoundError);
  });
});

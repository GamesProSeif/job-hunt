import { beforeEach, describe, expect, it } from "vitest";
import { createSampleCvVersion } from "@/cv/test-fixtures";
import { sampleSearchPreferences } from "./test-fixtures";
import { openDb, type Db } from "@/db/client";
import { CvVersionNotFoundError } from "@/cv/manage-versions";
import type { LocationTarget, MinSalary } from "./locations";
import {
  DEFAULT_SEARCH_PREFERENCES,
  getSearchPreferences,
  saveSearchPreferences,
  SearchPreferencesValidationError,
  type SearchPreferencesIssue,
} from "./preferences";

let db: Db;
beforeEach(() => {
  db = openDb(":memory:");
  createSampleCvVersion(db);
});

const worldwide: LocationTarget = { kind: "remote", worldwide: true, regions: [], countries: [] };

/** The preferences with `targets` as their location targets, saved, and the issues it was rejected with. */
function issuesOf(targets: unknown): SearchPreferencesIssue[] {
  try {
    saveSearchPreferences(db, { ...sampleSearchPreferences, locationTargets: targets as LocationTarget[] });
  } catch (error) {
    if (error instanceof SearchPreferencesValidationError) return error.issues;
    throw error;
  }
  return [];
}

describe("search preferences", () => {
  it("are the defaults until saved", () => {
    expect(getSearchPreferences(db)).toEqual(DEFAULT_SEARCH_PREFERENCES);
  });

  it("default to nothing personal: no roles, no targets, the system's time zone", () => {
    expect(DEFAULT_SEARCH_PREFERENCES).toEqual({
      targetRoles: [],
      locationTargets: [],
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      excludedCompanies: [],
      baseCvVersionId: null,
    });
  });

  it("save and read back, trimmed, with blank and repeated list entries dropped", () => {
    saveSearchPreferences(db, {
      targetRoles: [" AI Engineer ", "", "Full-Stack Engineer", "ai engineer"],
      locationTargets: [{ kind: "city", country: "DE", city: " Berlin ", workModes: ["hybrid"], minSalary: { amount: 60000, currency: "EUR", period: "year" } }],
      timezone: " Europe/Berlin ",
      excludedCompanies: ["Globex", " "],
      baseCvVersionId: 1,
    });

    expect(getSearchPreferences(db)).toEqual({
      targetRoles: ["AI Engineer", "Full-Stack Engineer"],
      locationTargets: [{ kind: "city", country: "DE", city: "Berlin", workModes: ["hybrid"], minSalary: { amount: 60000, currency: "EUR", period: "year" } }],
      timezone: "Europe/Berlin",
      excludedCompanies: ["Globex"],
      baseCvVersionId: 1,
    });
  });

  it("replace the previous preferences on a second save", () => {
    saveSearchPreferences(db, { ...sampleSearchPreferences, timezone: "Europe/Berlin" });
    saveSearchPreferences(db, { ...sampleSearchPreferences, locationTargets: [{ kind: "country", country: "EG", workModes: ["on-site"] }], timezone: "Asia/Dubai" });

    expect(getSearchPreferences(db)).toMatchObject({
      locationTargets: [{ kind: "country", country: "EG", workModes: ["on-site"] }],
      timezone: "Asia/Dubai",
    });
  });

  it("reject invalid fields, naming each, and save nothing", () => {
    const save = () =>
      saveSearchPreferences(db, { ...DEFAULT_SEARCH_PREFERENCES, targetRoles: [" "], locationTargets: [], timezone: "Mars/Olympus" });

    expect(save).toThrow(SearchPreferencesValidationError);
    try {
      save();
    } catch (error) {
      expect((error as SearchPreferencesValidationError).issues.map((issue) => issue.field)).toEqual([
        "targetRoles",
        "locationTargets",
        "timezone",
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

describe("location targets", () => {
  it("save and load in the order given", () => {
    const targets: LocationTarget[] = [
      { kind: "city", country: "AE", city: "Dubai", workModes: ["on-site", "hybrid"] },
      worldwide,
      { kind: "country", country: "DE", workModes: ["hybrid"] },
    ];

    saveSearchPreferences(db, { ...sampleSearchPreferences, locationTargets: targets });

    expect(getSearchPreferences(db).locationTargets).toEqual(targets);
  });

  it("lose exact duplicates, keeping the first", () => {
    saveSearchPreferences(db, {
      ...sampleSearchPreferences,
      locationTargets: [
        { kind: "remote", worldwide: false, regions: ["EMEA", "Europe"], countries: ["DE"] },
        { kind: "country", country: "DE", workModes: ["hybrid", "on-site"] },
        { kind: "remote", worldwide: false, regions: ["Europe", "EMEA"], countries: ["DE", "DE"] },
        { kind: "country", country: "DE", workModes: ["on-site", "hybrid"] },
        { kind: "country", country: "DE", workModes: ["on-site", "hybrid"], minSalary: { amount: 1, currency: "EUR", period: "year" } },
      ],
    });

    expect(getSearchPreferences(db).locationTargets).toEqual([
      { kind: "remote", worldwide: false, regions: ["Europe", "EMEA"], countries: ["DE"] },
      { kind: "country", country: "DE", workModes: ["on-site", "hybrid"] },
      { kind: "country", country: "DE", workModes: ["on-site", "hybrid"], minSalary: { amount: 1, currency: "EUR", period: "year" } },
    ]);
  });

  it("keep targets that differ only in their minimum or in the case of the city", () => {
    const germany = (minSalary?: MinSalary): LocationTarget => ({ kind: "country", country: "DE", workModes: ["hybrid"], ...(minSalary && { minSalary }) });
    const targets = [germany({ amount: 5, currency: "EUR", period: "year" }), germany({ amount: 9, currency: "EUR", period: "year" }), germany({ amount: 5, currency: "USD", period: "year" })];
    const cities: LocationTarget[] = [
      { kind: "city", country: "EG", city: "Cairo", workModes: ["hybrid"] },
      { kind: "city", country: "EG", city: "cairo", workModes: ["hybrid"] },
    ];

    saveSearchPreferences(db, { ...sampleSearchPreferences, locationTargets: [...targets, ...cities] });

    expect(getSearchPreferences(db).locationTargets).toEqual([...targets, ...cities]);
  });

  it("save a minimum per month or per year, per year when none is given", () => {
    const perMonth: MinSalary = { amount: 5000, currency: "EUR", period: "month" };
    const unspecified = { amount: 60000, currency: "EUR" } as MinSalary;

    saveSearchPreferences(db, {
      ...sampleSearchPreferences,
      locationTargets: [
        { kind: "country", country: "DE", workModes: ["hybrid"], minSalary: perMonth },
        { kind: "country", country: "FR", workModes: ["hybrid"], minSalary: unspecified },
      ],
    });

    expect(getSearchPreferences(db).locationTargets.map((target) => target.minSalary)).toEqual([perMonth, { ...unspecified, period: "year" }]);
  });

  it("reject a minimum that is neither per month nor per year", () => {
    const issues = issuesOf([{ ...worldwide, minSalary: { amount: 5000, currency: "USD", period: "week" } }]);

    expect(issues.map(({ index, subfield }) => [index, subfield])).toEqual([[0, "minPeriod"]]);
  });

  it("must not be empty", () => {
    expect(issuesOf([])).toEqual([{ field: "locationTargets", message: "Add at least one location target." }]);
  });

  it("reject a remote target with nothing chosen, on that target's regions", () => {
    expect(issuesOf([worldwide, { kind: "remote", worldwide: false, regions: [], countries: [] }])).toEqual([
      { field: "locationTargets", index: 1, subfield: "regions", message: "Pick Worldwide, or at least one region or country." },
    ]);
  });

  it("reject a remote target with both Worldwide and places", () => {
    expect(issuesOf([{ ...worldwide, regions: ["EMEA"] }])).toEqual([
      { field: "locationTargets", index: 0, subfield: "worldwide", message: "Pick Worldwide, or regions and countries, not both." },
    ]);
    expect(issuesOf([{ ...worldwide, countries: ["DE"] }])).toHaveLength(1);
  });

  it("reject an unknown country, region or currency, on the card that has it", () => {
    const issues = issuesOf([
      { kind: "country", country: "XX", workModes: ["hybrid"] },
      { kind: "remote", worldwide: false, regions: ["Atlantis"], countries: ["DE", "ZZ"] },
      { kind: "country", country: "DE", workModes: ["hybrid"], minSalary: { amount: 5, currency: "ZZZ", period: "year" } },
    ]);

    expect(issues.map(({ index, subfield }) => [index, subfield])).toEqual([
      [0, "country"],
      [1, "regions"],
      [1, "countries"],
      [2, "minCurrency"],
    ]);
  });

  it("reject a minimum that is not a positive whole number, or has no currency", () => {
    const issues = issuesOf([
      { ...worldwide, minSalary: { amount: 0, currency: "USD", period: "year" } },
      { ...worldwide, minSalary: { amount: -3, currency: "USD", period: "year" } },
      { ...worldwide, minSalary: { amount: 1.5, currency: "USD", period: "year" } },
      { ...worldwide, minSalary: { amount: Number.NaN, currency: "USD", period: "year" } },
      { ...worldwide, minSalary: { amount: 5000, currency: "", period: "year" } },
    ]);

    expect(issues.map(({ index, subfield }) => [index, subfield])).toEqual([
      [0, "minAmount"],
      [1, "minAmount"],
      [2, "minAmount"],
      [3, "minAmount"],
      [4, "minCurrency"],
    ]);
  });

  it("reject a city target without a city, and a country target without a work mode", () => {
    const issues = issuesOf([
      { kind: "city", country: "DE", city: "  ", workModes: ["hybrid"] },
      { kind: "country", country: "DE", workModes: [] },
    ]);

    expect(issues.map(({ index, subfield }) => [index, subfield])).toEqual([
      [0, "city"],
      [1, "workModes"],
    ]);
  });

  it("reject an unknown kind", () => {
    expect(issuesOf([{ kind: "moon" }]).map(({ index, subfield }) => [index, subfield])).toEqual([[0, "kind"]]);
  });
});

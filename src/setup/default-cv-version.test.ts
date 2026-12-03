import { describe, expect, it } from "vitest";
import { NoMasterProfileError, setMasterProfile } from "@/cv/master-profile";
import { sampleCv } from "@/cv/test-fixtures";
import { listCvVersions } from "@/cv/versions";
import { openDb } from "@/db/client";
import { getSearchPreferences, saveSearchPreferences } from "@/leads/preferences";
import { ensureDefaultCvVersion, getDefaultCvVersion } from "./default-cv-version";

const preferences = {
  targetRoles: ["AI Engineer"],
  locationTargets: [{ kind: "remote" as const, worldwide: true, regions: [], countries: [] }],
  timezone: "Europe/London",
  excludedCompanies: [],
  baseCvVersionId: null,
};

describe("the default CV version", () => {
  it("has none on a new install", () => {
    expect(getDefaultCvVersion(openDb(":memory:"))).toBeUndefined();
  });

  it("is copied from the master profile the first time, and made the default", () => {
    const db = openDb(":memory:");
    setMasterProfile(db, sampleCv);

    const { version, created } = ensureDefaultCvVersion(db);

    expect(created).toBe(true);
    expect(version).toMatchObject({ fromMasterProfile: true, cv: expect.objectContaining({ header: expect.objectContaining({ name: "Jane Doe" }) }) });
    expect(getSearchPreferences(db).baseCvVersionId).toBe(version.id);
    expect(getDefaultCvVersion(db)?.id).toBe(version.id);
  });

  it("never makes another copy when it is visited again", () => {
    const db = openDb(":memory:");
    setMasterProfile(db, sampleCv);
    const first = ensureDefaultCvVersion(db);

    const again = ensureDefaultCvVersion(db);

    expect(again).toMatchObject({ created: false, version: { id: first.version.id } });
    expect(listCvVersions(db)).toHaveLength(1);
  });

  it("keeps the other search preferences", () => {
    const db = openDb(":memory:");
    setMasterProfile(db, sampleCv);
    saveSearchPreferences(db, preferences);

    const { version } = ensureDefaultCvVersion(db);

    expect(getSearchPreferences(db)).toMatchObject({ targetRoles: ["AI Engineer"], timezone: "Europe/London", baseCvVersionId: version.id });
  });

  it("leaves a default the user already picked alone", () => {
    const db = openDb(":memory:");
    setMasterProfile(db, sampleCv);
    const first = ensureDefaultCvVersion(db).version;
    saveSearchPreferences(db, { ...preferences, baseCvVersionId: first.id });

    expect(ensureDefaultCvVersion(db)).toMatchObject({ created: false });
  });

  it("needs a master profile to copy from", () => {
    expect(() => ensureDefaultCvVersion(openDb(":memory:"))).toThrow(NoMasterProfileError);
  });
});

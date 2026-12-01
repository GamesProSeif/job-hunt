import { beforeEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "@/db/client";
import { exportBackup } from "@/db/backup";
import { cvSchema } from "./schema";
import { sampleCv } from "./test-fixtures";
import { ConflictingCvVersionSourceError, createCvVersion, CvValidationError, listCvVersions } from "./versions";
import { cvVersionOverview } from "./manage-versions";
import {
  createCvVersionFromMasterProfile,
  getMasterProfile,
  NoMasterProfileError,
  setMasterProfile,
} from "./master-profile";

let db: Db;
beforeEach(() => {
  db = openDb(":memory:");
});

describe("the master profile", () => {
  it("does not exist on a fresh install", () => {
    expect(getMasterProfile(db)).toBeUndefined();
  });

  it("refuses a profile without a name, title or email, storing nothing", () => {
    const blank = { header: { name: "", title: "", email: "" }, sections: [] };
    const error = (() => {
      try {
        setMasterProfile(db, blank);
      } catch (thrown) {
        return thrown;
      }
    })();
    expect(error).toBeInstanceOf(CvValidationError);
    expect((error as CvValidationError).issues.map((i) => i.path)).toEqual(["header.name", "header.title", "header.email"]);
    expect(getMasterProfile(db)).toBeUndefined();
  });

  it("stores a valid profile, and editing it again updates the one profile in place", () => {
    setMasterProfile(db, sampleCv);
    expect(getMasterProfile(db)).toEqual(cvSchema.parse(sampleCv));

    const edited = { ...sampleCv, header: { ...sampleCv.header, title: "Staff Engineer" } };
    setMasterProfile(db, edited);
    expect(getMasterProfile(db)?.header.title).toBe("Staff Engineer");
    expect(exportBackup(db).tables.master_profile).toHaveLength(1);
  });
});

describe("creating a CV version from the master profile", () => {
  it("stores a copy of the profile's CV, recorded as made from the master profile rather than another version", () => {
    setMasterProfile(db, sampleCv);
    const version = createCvVersionFromMasterProfile(db, { name: "CV - Acme", targetRole: "AI Engineer" });

    expect(version).toMatchObject({ name: "CV - Acme", targetRole: "AI Engineer", parentId: null, fromMasterProfile: true });
    expect(version.cv).toEqual(getMasterProfile(db));
    expect(cvVersionOverview(db)[0].parent).toEqual({ kind: "master-profile", name: "Master profile" });
  });

  it("fails clearly when there is no master profile", () => {
    expect(() => createCvVersionFromMasterProfile(db, { name: "CV - Acme" })).toThrow(NoMasterProfileError);
    expect(listCvVersions(db)).toEqual([]);
  });

  it("keeps parentId a foreign key between versions", () => {
    expect(() => createCvVersion(db, { name: "Orphan", cv: sampleCv, parentId: 0 })).toThrow(/FOREIGN KEY/);
  });

  it("refuses a version made from both the master profile and another version", () => {
    const base = createCvVersion(db, { name: "Base", cv: sampleCv });
    expect(() => createCvVersion(db, { name: "Both", cv: sampleCv, parentId: base.id, fromMasterProfile: true })).toThrow(ConflictingCvVersionSourceError);
  });
});

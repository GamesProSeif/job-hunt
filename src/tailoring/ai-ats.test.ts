import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApplication, linkCvVersion } from "@/applications/applications";
import { isCvVersionInUse, updateCvVersionContent, updateCvVersionDetails } from "@/cv/manage-versions";
import { createSampleCvVersion } from "@/cv/test-fixtures";
import { createCvVersion, getCvVersion } from "@/cv/versions";
import { openDb, type Db } from "@/db/client";
import { aiAtsStaleness, AiAtsValidationError, getLatestAiAtsCheck, isAiAtsCheckStale, saveAiAtsCheck } from "./ai-ats";
import { aiAtsResultSchema } from "./ai-ats-schema";

const result = {
  score: 78,
  matched: [{ requirement: "TypeScript", evidence: "Built APIs in TypeScript" }],
  missing: [{ requirement: "Terraform", note: "Not in the CV" }, { requirement: "Go" }],
};
const acme = { company: "Acme", position: "AI Engineer", channel: "Wellfound", appliedOn: "2026-11-30", jobDescription: "TypeScript and Terraform." };

let db: Db;
beforeEach(() => {
  db = openDb(":memory:");
  createSampleCvVersion(db);
});
afterEach(() => vi.useRealTimers());

describe("the AI ATS result schema", () => {
  it("requires a score", () => {
    const { score, ...withoutScore } = result;
    expect(score).toBe(78);
    expect(aiAtsResultSchema.safeParse(withoutScore).success).toBe(false);
  });

  it.each([0, 1, 50, 100])("accepts the score %s", (score) => {
    expect(aiAtsResultSchema.parse({ ...result, score }).score).toBe(score);
  });

  it.each([-1, 101, 72.5, Number.NaN, "80", null])("rejects the score %s", (score) => {
    expect(aiAtsResultSchema.safeParse({ ...result, score }).success).toBe(false);
  });
});

describe("saveAiAtsCheck", () => {
  it("stores the check with its score and the version it judged, and it is the latest", () => {
    const { id } = createApplication(db, { ...acme, cvVersionId: 1 });

    const saved = saveAiAtsCheck(db, id, result);

    expect(saved).toMatchObject({ applicationId: id, cvVersionId: 1, ...result });
    expect(getLatestAiAtsCheck(db, id)).toEqual(saved);
  });

  it("rejects a check without a valid score, naming the field and saving nothing", () => {
    const { id } = createApplication(db, { ...acme, cvVersionId: 1 });

    for (const score of [undefined, -5, 120, 0.5]) {
      expect(() => saveAiAtsCheck(db, id, { ...result, score } as never)).toThrow(AiAtsValidationError);
    }
    expect(() => saveAiAtsCheck(db, id, { ...result, score: 101 })).toThrow(/score: /);
    expect(getLatestAiAtsCheck(db, id)).toBeUndefined();
  });

  it("does not lock the version of a draft application", () => {
    const { id } = createApplication(db, { ...acme, cvVersionId: 1 }, { draft: true });

    saveAiAtsCheck(db, id, result);

    expect(isCvVersionInUse(db, 1)).toBe(false);
    expect(() => updateCvVersionContent(db, 1, getCvVersion(db, 1)!.cv)).not.toThrow();
  });

  it("does not lock a version that was named for the check", () => {
    const { id } = createApplication(db, acme, { draft: true });
    const other = createCvVersion(db, { name: "Other", cv: getCvVersion(db, 1)!.cv });

    saveAiAtsCheck(db, id, result, other.id);

    expect(isCvVersionInUse(db, other.id)).toBe(false);
  });
});

describe("a check going stale", () => {
  const at = (iso: string) => new Date(iso);

  it("is current while the application uses the version it judged and the version is unchanged since", () => {
    const check = { cvVersionId: 3, createdAt: at("2026-12-01T10:00:00Z") };

    expect(aiAtsStaleness(check, { id: 3, updatedAt: at("2026-12-01T09:00:00Z") })).toBeNull();
    expect(aiAtsStaleness(check, { id: 3, updatedAt: at("2026-12-01T10:00:00Z") })).toBeNull();
    expect(isAiAtsCheckStale(check, { id: 3, updatedAt: at("2026-12-01T09:00:00Z") })).toBe(false);
  });

  it("is stale when the version was edited after the check", () => {
    const check = { cvVersionId: 3, createdAt: at("2026-12-01T10:00:00Z") };

    expect(aiAtsStaleness(check, { id: 3, updatedAt: at("2026-12-01T10:00:01Z") })).toBe("edited");
    expect(isAiAtsCheckStale(check, { id: 3, updatedAt: at("2026-12-01T10:00:01Z") })).toBe(true);
  });

  it("is stale when the application uses another version, or none", () => {
    const check = { cvVersionId: 3, createdAt: at("2026-12-01T10:00:00Z") };

    expect(aiAtsStaleness(check, { id: 4, updatedAt: at("2026-11-01T00:00:00Z") })).toBe("other-version");
    expect(aiAtsStaleness(check, null)).toBe("other-version");
  });

  it("goes stale when the version's content or details are edited after the check", () => {
    // After the sample version was made, so the check starts out current.
    const start = Date.now() + 3_600_000;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(start);
    const { id } = createApplication(db, { ...acme, cvVersionId: 1 }, { draft: true });
    const check = saveAiAtsCheck(db, id, result);
    expect(aiAtsStaleness(check, getCvVersion(db, 1)!)).toBeNull();

    vi.setSystemTime(start + 300_000);
    updateCvVersionContent(db, 1, getCvVersion(db, 1)!.cv);
    expect(aiAtsStaleness(check, getCvVersion(db, 1)!)).toBe("edited");

    const second = saveAiAtsCheck(db, id, result);
    expect(aiAtsStaleness(second, getCvVersion(db, 1)!)).toBeNull();
    vi.setSystemTime(start + 600_000);
    updateCvVersionDetails(db, 1, { name: "Renamed", targetRole: "" });
    expect(aiAtsStaleness(second, getCvVersion(db, 1)!)).toBe("edited");
  });

  it("goes stale when the application is linked to another version", () => {
    const { id } = createApplication(db, { ...acme, cvVersionId: 1 }, { draft: true });
    const check = saveAiAtsCheck(db, id, result);
    const other = createCvVersion(db, { name: "Other", cv: getCvVersion(db, 1)!.cv });
    expect(aiAtsStaleness(check, getCvVersion(db, 1)!)).toBeNull();

    linkCvVersion(db, id, other.id);

    expect(aiAtsStaleness(check, getCvVersion(db, other.id)!)).toBe("other-version");
  });
});

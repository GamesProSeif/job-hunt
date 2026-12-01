import type { Db } from "@/db/client";
import { ApplicationNotFoundError, getApplication, linkCvVersion, type Application } from "@/applications/applications";
import { checkCv, type AtsReport } from "@/ats/check";
import type { Keyword, KeywordReport } from "@/ats/keywords";
import { CvVersionNotFoundError } from "@/cv/manage-versions";
import { requireMasterProfile } from "@/cv/master-profile";
import { parseCv, type Cv, type CvInput } from "@/cv/schema";
import type { PageLimit } from "@/cv/page-limit";
import { getPageLimit } from "@/settings/page-limit";
import { createCvVersion, CvValidationError, getCvVersion, getNewestCvVersion, type CvVersion } from "@/cv/versions";

/**
 * What tailoring a CV for an application starts from: the job description, the master profile (where every fact
 * comes from) and the comparison version (the baseline of the before/after ATS check). See ADR-0004.
 */
export type TailoringContext = {
  application: Application;
  masterProfile: Cv;
  /** The version asked for, else the application's CV version, else the newest version; null when there is none. */
  compareWith: CvVersion | null;
  /** The user's page limit, which the tailored CV must fit within. */
  pageLimit: PageLimit;
};

/** The application has no job description to tailor against. */
export class NoJobDescriptionError extends Error {
  constructor(readonly applicationId: number) {
    super(`Application ${applicationId} has no job description to tailor against`);
    this.name = "NoJobDescriptionError";
  }
}

/**
 * Look up what to tailor for an application. `compareWithId` picks the comparison version; without it the
 * application's CV version is compared with, or the newest version when it has none. Throws
 * `ApplicationNotFoundError`, `NoJobDescriptionError`, `NoMasterProfileError` or `CvVersionNotFoundError`.
 */
export function getTailoringContext(db: Db, applicationId: number, compareWithId?: number): TailoringContext {
  const application = getApplication(db, applicationId);
  if (!application) throw new ApplicationNotFoundError(applicationId);
  if (!application.jobDescription.trim()) throw new NoJobDescriptionError(applicationId);
  const masterProfile = requireMasterProfile(db);
  const pageLimit = getPageLimit(db);
  const id = compareWithId ?? application.cvVersionId;
  if (id === null) return { application, masterProfile, compareWith: getNewestCvVersion(db) ?? null, pageLimit };
  const compareWith = getCvVersion(db, id);
  if (!compareWith) throw new CvVersionNotFoundError(id);
  return { application, masterProfile, compareWith, pageLimit };
}

/** A tailored CV to store for an application; the name defaults to "<company> - <position>", the role to the position. */
export type TailoredVersionInput = { cv: CvInput; name?: string; targetRole?: string };

/**
 * Store a tailored version, recorded as made from the master profile, and link it to the application, in one
 * transaction. Throws `CvValidationError` listing each invalid field; nothing is saved then.
 */
export function saveTailoredVersion(db: Db, context: TailoringContext, input: TailoredVersionInput): CvVersion {
  const { application } = context;
  return db.transaction((tx) => {
    const version = createCvVersion(tx, {
      name: input.name ?? `${application.company} - ${application.position}`,
      cv: input.cv,
      targetRole: input.targetRole ?? application.position,
      fromMasterProfile: true,
    });
    linkCvVersion(tx, application.id, version.id);
    return version;
  });
}

/** One side of a before/after ATS comparison. */
export type AtsSnapshot = Omit<AtsReport, "text" | "keywords"> & {
  /** The version checked; null for a draft not stored yet. */
  versionId: number | null;
  keywords: KeywordReport;
};

/**
 * The rule-based ATS check of the tailored CV against the application's job description, compared with the
 * comparison version's when there is one. Without one, `before` is null and there is nothing gained or lost.
 */
export type TailoringAtsReport =
  | {
      before: AtsSnapshot;
      after: AtsSnapshot;
      /** Keywords the tailored CV matches and the comparison version did not. */
      gained: Keyword[];
      /** Keywords the comparison version matched and the tailored CV does not. */
      lost: Keyword[];
    }
  | { before: null; after: AtsSnapshot };

async function snapshot(cv: Cv, versionId: number | null, context: TailoringContext): Promise<AtsSnapshot> {
  const { text, keywords, ...report } = await checkCv(cv, context.pageLimit, context.application.jobDescription);
  void text;
  if (!keywords) throw new Error("A tailoring context always has a job description; see getTailoringContext.");
  return { ...report, versionId, keywords };
}

/** Run the rule-based ATS check on the tailored CV, and on the comparison version if any, against the job description. */
export async function compareAts(
  context: TailoringContext,
  tailored: { cv: Cv; versionId: number | null },
): Promise<TailoringAtsReport> {
  const after = await snapshot(tailored.cv, tailored.versionId, context);
  if (!context.compareWith) return { before: null, after };
  const before = await snapshot(context.compareWith.cv, context.compareWith.id, context);
  const terms = (keywords: Keyword[]) => new Set(keywords.map((k) => k.term));
  const matchedBefore = terms(before.keywords.matched);
  const matchedAfter = terms(after.keywords.matched);
  return {
    before,
    after,
    gained: after.keywords.matched.filter((k) => !matchedBefore.has(k.term)),
    lost: before.keywords.matched.filter((k) => !matchedAfter.has(k.term)),
  };
}

/** Check an unsaved draft against the comparison version, for iterating before storing it. Throws `CvValidationError` for an invalid draft. */
export function checkTailoredDraft(context: TailoringContext, draft: CvInput): Promise<TailoringAtsReport> {
  const parsed = parseCv(draft);
  if (!parsed.success) throw new CvValidationError(parsed.issues);
  return compareAts(context, { cv: parsed.cv, versionId: null });
}

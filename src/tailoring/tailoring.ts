import type { Db } from "@/db/client";
import { ApplicationNotFoundError, getApplication, linkCvVersion, type Application } from "@/applications/applications";
import { checkCv, type AtsReport } from "@/ats/check";
import type { Keyword, KeywordReport } from "@/ats/keywords";
import { CvVersionNotFoundError } from "@/cv/manage-versions";
import { parseCv, type Cv, type CvInput } from "@/cv/schema";
import { createCvVersion, CvValidationError, getCvVersion, getNewestCvVersion, type CvVersion } from "@/cv/versions";

/** What tailoring a CV for an application starts from: the job description and the CV version to tailor. */
export type TailoringContext = {
  application: Application;
  /** The version to tailor: the one asked for, else the application's CV version, else the newest version. */
  source: CvVersion;
};

/** The application has no job description to tailor against. */
export class NoJobDescriptionError extends Error {
  constructor(readonly applicationId: number) {
    super(`Application ${applicationId} has no job description to tailor against`);
    this.name = "NoJobDescriptionError";
  }
}

/** No version was asked for, the application has none, and the database has none either. */
export class NoCvVersionToTailorError extends Error {
  constructor() {
    super("There is no CV version to tailor");
    this.name = "NoCvVersionToTailorError";
  }
}

/**
 * Look up what to tailor for an application. `fromVersionId` picks the source version; without it the application's
 * CV version is the source, or the newest version when it has none. Throws `ApplicationNotFoundError`,
 * `NoJobDescriptionError`, `CvVersionNotFoundError` or `NoCvVersionToTailorError`.
 */
export function getTailoringContext(db: Db, applicationId: number, fromVersionId?: number): TailoringContext {
  const application = getApplication(db, applicationId);
  if (!application) throw new ApplicationNotFoundError(applicationId);
  if (!application.jobDescription.trim()) throw new NoJobDescriptionError(applicationId);
  const sourceId = fromVersionId ?? application.cvVersionId;
  if (sourceId === null) {
    const newest = getNewestCvVersion(db);
    if (!newest) throw new NoCvVersionToTailorError();
    return { application, source: newest };
  }
  const source = getCvVersion(db, sourceId);
  if (!source) throw new CvVersionNotFoundError(sourceId);
  return { application, source };
}

/** A tailored CV to store for an application; the name defaults to "<source name> - <company>", the role to the position. */
export type TailoredVersionInput = { cv: CvInput; name?: string; targetRole?: string };

/**
 * Store a tailored version of the context's source (recorded as its parent) and link it to the application, in one
 * transaction. Throws `CvValidationError` listing each invalid field; nothing is saved then.
 */
export function saveTailoredVersion(db: Db, context: TailoringContext, input: TailoredVersionInput): CvVersion {
  const { application, source } = context;
  return db.transaction((tx) => {
    const version = createCvVersion(tx, {
      name: input.name ?? `${source.name} - ${application.company}`,
      cv: input.cv,
      targetRole: input.targetRole ?? application.position,
      parentId: source.id,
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

/** The rule-based ATS check of the source CV and the tailored one, against the application's job description. */
export type TailoringAtsReport = {
  before: AtsSnapshot;
  after: AtsSnapshot;
  /** Keywords the tailored CV matches and the source did not. */
  gained: Keyword[];
  /** Keywords the source matched and the tailored CV does not. */
  lost: Keyword[];
};

async function snapshot(cv: Cv, versionId: number | null, jobDescription: string): Promise<AtsSnapshot> {
  const { text, keywords, ...report } = await checkCv(cv, jobDescription);
  void text;
  if (!keywords) throw new Error("A tailoring context always has a job description; see getTailoringContext.");
  return { ...report, versionId, keywords };
}

/** Run the rule-based ATS check on the source and the tailored CV against the application's job description. */
export async function compareAts(
  context: TailoringContext,
  tailored: { cv: Cv; versionId: number | null },
): Promise<TailoringAtsReport> {
  const { jobDescription } = context.application;
  const before = await snapshot(context.source.cv, context.source.id, jobDescription);
  const after = await snapshot(tailored.cv, tailored.versionId, jobDescription);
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

/** Compare an unsaved draft against the source, for iterating before storing it. Throws `CvValidationError` for an invalid draft. */
export function checkTailoredDraft(context: TailoringContext, draft: CvInput): Promise<TailoringAtsReport> {
  const parsed = parseCv(draft);
  if (!parsed.success) throw new CvValidationError(parsed.issues);
  return compareAts(context, { cv: parsed.cv, versionId: null });
}

import type { Db } from "@/db/client";
import { ApplicationNotFoundError, getApplication, type Application } from "@/applications/applications";
import { getMasterProfile } from "@/cv/master-profile";
import { renderPdf } from "@/cv/render-pdf";
import type { Cv } from "@/cv/schema";
import { getCvVersion, type CvVersion } from "@/cv/versions";
import { getCoverLetter } from "./cover-letters";
import { findUngroundedNumbers } from "./grounding";
import { renderCoverLetterHtml } from "./render";
import { parseCoverLetter, type CoverLetter } from "./schema";

/** Why a cover letter run cannot start for an application. */
export type CoverLetterBlocker = "no-job-description" | "no-cv-version" | "no-master-profile";

/** The reason to show when a cover letter run cannot start. */
export const COVER_LETTER_BLOCKER_MESSAGES: Record<CoverLetterBlocker, string> = {
  "no-job-description": "This application has no job description to write the cover letter for. Add one with Edit.",
  "no-cv-version": "This application has no CV version linked. Tailor a CV for it, or link one with Edit, first.",
  "no-master-profile": "There is no master profile to write from yet. Fill it in on the Profile page.",
};

/**
 * What stops a cover letter run for the application, if anything: the job description first, then the linked CV
 * version, then the master profile. Unlike the letter's sender, it never falls back to another CV version.
 */
export function coverLetterBlocker(
  application: { jobDescription: string; cvVersionId: number | null },
  { hasMasterProfile }: { hasMasterProfile: boolean },
): CoverLetterBlocker | null {
  if (!application.jobDescription.trim()) return "no-job-description";
  if (application.cvVersionId === null) return "no-cv-version";
  if (!hasMasterProfile) return "no-master-profile";
  return null;
}

/** The cover letter run cannot write for the application: see `blocker`. */
export class CoverLetterBlockedError extends Error {
  constructor(readonly blocker: CoverLetterBlocker) {
    super(COVER_LETTER_BLOCKER_MESSAGES[blocker]);
    this.name = "CoverLetterBlockedError";
  }
}

/** What a cover letter is written from: the application, the master profile, the linked CV version and the saved letter. */
export type CoverLetterContext = {
  application: Application;
  masterProfile: Cv;
  /** The application's linked CV version: the letter's header, and the CV the letter goes with. */
  cvVersion: CvVersion;
  /** The application's saved letter, which a save replaces; null when there is none. */
  currentLetter: CoverLetter | null;
};

/**
 * Look up what to write for an application. Throws `ApplicationNotFoundError`, or `CoverLetterBlockedError` when it
 * has no job description, no linked CV version or there is no master profile.
 */
export function getCoverLetterContext(db: Db, applicationId: number): CoverLetterContext {
  const application = getApplication(db, applicationId);
  if (!application) throw new ApplicationNotFoundError(applicationId);
  const masterProfile = getMasterProfile(db);
  const cvVersion = application.cvVersionId === null ? undefined : getCvVersion(db, application.cvVersionId);
  const blocker = coverLetterBlocker({ jobDescription: application.jobDescription, cvVersionId: cvVersion?.id ?? null }, { hasMasterProfile: masterProfile !== undefined });
  if (blocker !== null) throw new CoverLetterBlockedError(blocker);
  return { application, masterProfile: masterProfile!, cvVersion: cvVersion!, currentLetter: getCoverLetter(db, applicationId)?.letter ?? null };
}

/** The text a CV states, for finding numbers in: its strings and the years of its dates (a date's month is not a count). */
function cvText(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(cvText);
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, child]) => (key === "year" && typeof child === "number" ? [String(child)] : cvText(child)));
  }
  return [];
}

/** The texts a number in the letter may come from: the master profile, the linked CV version, the job description and the run's answers. */
export function numberSources({ application, masterProfile, cvVersion }: CoverLetterContext, answers: readonly string[]): string[] {
  return [...cvText(masterProfile), ...cvText(cvVersion.cv), application.jobDescription, ...answers];
}

/** A draft that passes every check, as the letter to save, with the pages it renders to. */
export type CoverLetterCheck = { ok: true; letter: CoverLetter; pageCount: number } | { ok: false; problems: string[] };

/**
 * Check a draft the way a save does: it validates against the schema, renders to one page (under the linked CV
 * version's header, dated the day applied, as the PDF is) and states no number missing from the master profile, the CV
 * version, the job description and `answers`. Returns every problem found; saves nothing.
 */
export async function checkCoverLetter(context: CoverLetterContext, draft: unknown, answers: readonly string[]): Promise<CoverLetterCheck> {
  const parsed = parseCoverLetter(draft);
  if (!parsed.success) return { ok: false, problems: parsed.issues.map((issue) => `${issue.path || "(letter)"}: ${issue.message}`) };
  const { letter } = parsed;

  const problems = findUngroundedNumbers(letter, numberSources(context, answers)).map(
    ({ value, path }) => `The number ${value} (${path}) is not in the master profile, the CV version, the job description or the user's answers`,
  );
  const { pageCount } = await renderPdf(renderCoverLetterHtml({ sender: context.cvVersion.cv.header, date: context.application.appliedOn, letter }));
  if (pageCount > 1) problems.push(`The letter runs to ${pageCount} pages; it must fit on one page. Shorten it.`);
  return problems.length > 0 ? { ok: false, problems } : { ok: true, letter, pageCount };
}

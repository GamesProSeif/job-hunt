import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { coverLetters } from "@/db/schema";
import { ApplicationNotFoundError, getApplication, type Application } from "@/applications/applications";
import { getCvVersion, getNewestCvVersion } from "@/cv/versions";
import type { Cv } from "@/cv/schema";
import { parseCoverLetter, type CoverLetterInput, type CoverLetterIssue } from "./schema";
import type { PrintableCoverLetter } from "./markup";

export type CoverLetterRecord = typeof coverLetters.$inferSelect;

/** A cover letter failed schema validation; `issues` names each offending field path and why. Nothing was saved. */
export class CoverLetterValidationError extends Error {
  readonly issues: CoverLetterIssue[];

  constructor(issues: CoverLetterIssue[]) {
    super(`Invalid cover letter:\n${issues.map((i) => `  ${i.path || "(root)"}: ${i.message}`).join("\n")}`);
    this.name = "CoverLetterValidationError";
    this.issues = issues;
  }
}

/** The application already has a cover letter, and the caller asked not to replace it. */
export class CoverLetterExistsError extends Error {
  constructor(readonly applicationId: number) {
    super(`Application ${applicationId} already has a cover letter`);
    this.name = "CoverLetterExistsError";
  }
}

/** There is no CV version to take a cover letter's header (name and contact details) from. */
export class NoCvForCoverLetterError extends Error {
  constructor() {
    super("There is no CV version to take the cover letter's name and contact details from; create a CV version first");
    this.name = "NoCvForCoverLetterError";
  }
}

/** The application's cover letter, if it has one. */
export function getCoverLetter(db: Db, applicationId: number): CoverLetterRecord | undefined {
  return db.select().from(coverLetters).where(eq(coverLetters.applicationId, applicationId)).get();
}

/**
 * Save the application's cover letter, replacing the one it has unless `replace` is false. Throws
 * `CoverLetterValidationError` for invalid fields, `ApplicationNotFoundError` for an unknown application, and
 * `CoverLetterExistsError` when it has a letter and `replace` is false.
 */
export function saveCoverLetter(
  db: Db,
  applicationId: number,
  input: CoverLetterInput,
  { replace = true }: { replace?: boolean } = {},
): CoverLetterRecord {
  const parsed = parseCoverLetter(input);
  if (!parsed.success) throw new CoverLetterValidationError(parsed.issues);
  const { letter } = parsed;
  return db.transaction((tx) => {
    if (!getApplication(tx, applicationId)) throw new ApplicationNotFoundError(applicationId);
    if (!replace && getCoverLetter(tx, applicationId)) throw new CoverLetterExistsError(applicationId);
    return tx
      .insert(coverLetters)
      .values({ applicationId, letter })
      .onConflictDoUpdate({ target: coverLetters.applicationId, set: { letter, updatedAt: new Date() } })
      .returning()
      .get();
  });
}

/**
 * Who the letter is from: the header (name, title, contact details) of the application's CV version, so the letter
 * matches the CV sent with it. An application without a CV version takes the newest CV version's header. Throws
 * `NoCvForCoverLetterError` when there are no CV versions at all.
 */
export function coverLetterSender(db: Db, application: Pick<Application, "cvVersionId">): Cv["header"] {
  const version =
    (application.cvVersionId !== null && getCvVersion(db, application.cvVersionId)) ||
    getNewestCvVersion(db);
  if (!version) throw new NoCvForCoverLetterError();
  return version.cv.header;
}

/** The application's cover letter as printed: under its CV's header, dated the day applied. Undefined without one. */
export function printableCoverLetter(db: Db, applicationId: number): PrintableCoverLetter | undefined {
  const application = getApplication(db, applicationId);
  const record = application && getCoverLetter(db, applicationId);
  if (!application || !record) return undefined;
  return { sender: coverLetterSender(db, application), date: application.appliedOn, letter: record.letter };
}

import { asc, desc, eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { cvVersions } from "@/db/schema";
import { parseCv, type CvInput, type CvIssue } from "./schema";

export type CvVersion = typeof cvVersions.$inferSelect;
export type CvVersionSummary = Omit<CvVersion, "cv">;

export type NewCvVersion = {
  name: string;
  cv: CvInput;
  targetRole?: string | null;
  parentId?: number | null;
};

/** A CV failed schema validation; `issues` names each offending field path and why. */
export class CvValidationError extends Error {
  readonly issues: CvIssue[];

  constructor(issues: CvIssue[]) {
    super(`Invalid CV:\n${issues.map((i) => `  ${i.path || "(root)"}: ${i.message}`).join("\n")}`);
    this.name = "CvValidationError";
    this.issues = issues;
  }
}

/** Store a new CV version. The CV is validated first; throws a `CvValidationError` listing each invalid field. */
export function createCvVersion(db: Db, input: NewCvVersion): CvVersion {
  const parsed = parseCv(input.cv);
  if (!parsed.success) throw new CvValidationError(parsed.issues);
  const { cv } = parsed;
  return db
    .insert(cvVersions)
    .values({ name: input.name, cv, targetRole: input.targetRole ?? null, parentId: input.parentId ?? null })
    .returning()
    .get();
}

export function getCvVersion(db: Db, id: number): CvVersion | undefined {
  return db.select().from(cvVersions).where(eq(cvVersions.id, id)).get();
}

/** Look up a version by an id taken from a URL; undefined unless it is a whole number of an existing version. */
export function findCvVersion(db: Db, id: string): CvVersion | undefined {
  return /^\d+$/.test(id) ? getCvVersion(db, Number(id)) : undefined;
}

/** "Jane Doe - CV 1.0.pdf" */
export function cvPdfFileName(version: CvVersion): string {
  return `${version.cv.header.name} - ${version.name}.pdf`;
}

/** The most recently created version, if there is any. */
export function getNewestCvVersion(db: Db): CvVersion | undefined {
  return db.select().from(cvVersions).orderBy(desc(cvVersions.id)).limit(1).get();
}

/** All versions, oldest first, without their CV content. */
export function listCvVersions(db: Db): CvVersionSummary[] {
  return db
    .select({
      id: cvVersions.id,
      name: cvVersions.name,
      targetRole: cvVersions.targetRole,
      parentId: cvVersions.parentId,
      createdAt: cvVersions.createdAt,
    })
    .from(cvVersions)
    .orderBy(asc(cvVersions.id))
    .all();
}

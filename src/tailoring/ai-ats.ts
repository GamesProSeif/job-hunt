import { desc, eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { aiAtsChecks } from "@/db/schema";
import { ApplicationNotFoundError, getApplication } from "@/applications/applications";
import { CvVersionNotFoundError } from "@/cv/manage-versions";
import { getCvVersion } from "@/cv/versions";
import { aiAtsResultSchema, type AiAtsResult, type AiAtsResultInput } from "./ai-ats-schema";

/** A stored AI ATS check: which application and CV version it judged, and what it found. */
export type AiAtsCheck = AiAtsResult & { id: number; applicationId: number; cvVersionId: number; createdAt: Date };

/** The AI ATS check failed validation; `issues` names each offending field path. Nothing was saved. */
export class AiAtsValidationError extends Error {
  constructor(readonly issues: { path: string; message: string }[]) {
    super(`Invalid AI ATS check:\n${issues.map((i) => `  ${i.path || "(root)"}: ${i.message}`).join("\n")}`);
    this.name = "AiAtsValidationError";
  }
}

/** The application has no CV version and none was named, so there is nothing to record the check against. */
export class NoCvVersionToCheckError extends Error {
  constructor(readonly applicationId: number) {
    super(`Application ${applicationId} has no CV version`);
    this.name = "NoCvVersionToCheckError";
  }
}

function toCheck(row: typeof aiAtsChecks.$inferSelect): AiAtsCheck {
  const { result, ...rest } = row;
  return { ...rest, ...result };
}

/**
 * Store Claude's AI ATS check of an application's CV version (or `cvVersionId`). It does not lock the version: editing
 * it afterwards makes the check stale (see `isAiAtsCheckStale`). Throws `AiAtsValidationError`,
 * `ApplicationNotFoundError`, `CvVersionNotFoundError` or `NoCvVersionToCheckError`.
 */
export function saveAiAtsCheck(db: Db, applicationId: number, input: AiAtsResultInput, cvVersionId?: number): AiAtsCheck {
  const application = getApplication(db, applicationId);
  if (!application) throw new ApplicationNotFoundError(applicationId);
  const versionId = cvVersionId ?? application.cvVersionId;
  if (versionId === null) throw new NoCvVersionToCheckError(applicationId);
  if (!getCvVersion(db, versionId)) throw new CvVersionNotFoundError(versionId);
  const parsed = aiAtsResultSchema.safeParse(input);
  if (!parsed.success) {
    throw new AiAtsValidationError(parsed.error.issues.map((i) => ({ path: i.path.map(String).join("."), message: i.message })));
  }
  return toCheck(db.insert(aiAtsChecks).values({ applicationId, cvVersionId: versionId, result: parsed.data, createdAt: new Date() }).returning().get());
}

/** Why a check is stale: the application uses another CV version now, or the version was edited after the check. */
export type AiAtsStaleness = "other-version" | "edited";

/**
 * Why a check no longer describes what the application sends, or null while it still does. `version` is the
 * application's current CV version (null when it has none, which counts as another version).
 */
export function aiAtsStaleness(check: Pick<AiAtsCheck, "cvVersionId" | "createdAt">, version: { id: number; updatedAt: Date } | null): AiAtsStaleness | null {
  if (version === null || version.id !== check.cvVersionId) return "other-version";
  return version.updatedAt.getTime() > check.createdAt.getTime() ? "edited" : null;
}

/** Whether a check is stale (see `aiAtsStaleness`). */
export function isAiAtsCheckStale(check: Pick<AiAtsCheck, "cvVersionId" | "createdAt">, version: { id: number; updatedAt: Date } | null): boolean {
  return aiAtsStaleness(check, version) !== null;
}

/** The application's most recent AI ATS check, if it has one. */
export function getLatestAiAtsCheck(db: Db, applicationId: number): AiAtsCheck | undefined {
  const row = db
    .select()
    .from(aiAtsChecks)
    .where(eq(aiAtsChecks.applicationId, applicationId))
    .orderBy(desc(aiAtsChecks.id))
    .limit(1)
    .get();
  return row && toCheck(row);
}

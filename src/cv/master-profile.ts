import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { masterProfile } from "@/db/schema";
import { parseCv, type Cv, type CvInput } from "./schema";
import { createCvVersion, CvValidationError, type CvVersion } from "./versions";

/** The master profile is a single row; this is its id. */
const ROW_ID = 1;

/** There is no master profile yet: the user has to fill it in first. */
export class NoMasterProfileError extends Error {
  constructor() {
    super("There is no master profile yet");
    this.name = "NoMasterProfileError";
  }
}

/** The master profile's CV, or undefined before it is first saved. */
export function getMasterProfile(db: Db): Cv | undefined {
  return db.select({ cv: masterProfile.cv }).from(masterProfile).where(eq(masterProfile.id, ROW_ID)).get()?.cv;
}

/** Like `getMasterProfile`, but throws `NoMasterProfileError` when there is none. */
export function requireMasterProfile(db: Db): Cv {
  const cv = getMasterProfile(db);
  if (!cv) throw new NoMasterProfileError();
  return cv;
}

/**
 * Store the master profile, replacing the one there is (it is edited in place, never versioned). Validated like a
 * CV version; throws `CvValidationError` listing each invalid field, and stores nothing then.
 */
export function setMasterProfile(db: Db, input: CvInput): Cv {
  const parsed = parseCv(input);
  if (!parsed.success) throw new CvValidationError(parsed.issues);
  const { cv } = parsed;
  db.insert(masterProfile)
    .values({ id: ROW_ID, cv })
    .onConflictDoUpdate({ target: masterProfile.id, set: { cv, updatedAt: new Date() } })
    .run();
  return cv;
}

/**
 * Store a new CV version holding a full copy of the master profile, for the user to cut down. It records that it was
 * made from the master profile, and has no parent version. Throws `NoMasterProfileError` when there is none.
 */
export function createCvVersionFromMasterProfile(db: Db, input: { name: string; targetRole?: string | null }): CvVersion {
  const cv = requireMasterProfile(db);
  return createCvVersion(db, { name: input.name, cv, targetRole: input.targetRole, fromMasterProfile: true });
}

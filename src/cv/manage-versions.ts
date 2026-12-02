import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { cvVersions, lockedCvVersions } from "@/db/schema";
import { parseCv, type CvInput } from "./schema";
import {
  createCvVersion,
  CvValidationError,
  getCvVersion,
  listCvVersions,
  type CvVersion,
  type CvVersionSummary,
} from "./versions";

/** There is no CV version with this id. */
export class CvVersionNotFoundError extends Error {
  constructor(readonly id: number) {
    super(`No CV version with id ${id}`);
    this.name = "CvVersionNotFoundError";
  }
}

function requireCvVersion(db: Db, id: number): CvVersion {
  const version = getCvVersion(db, id);
  if (!version) throw new CvVersionNotFoundError(id);
  return version;
}

/** Copy a version into a new one named "<name> (copy)", with the same CV and target role, recording the original as its parent. */
export function duplicateCvVersion(db: Db, id: number): CvVersion {
  const original = requireCvVersion(db, id);
  return createCvVersion(db, {
    name: `${original.name} (copy)`,
    cv: original.cv,
    targetRole: original.targetRole,
    parentId: original.id,
  });
}

/** What a version was made from: another version, or the master profile. */
export type CvVersionParent = { kind: "version"; id: number; name: string } | { kind: "master-profile"; name: "Master profile" };

/** What a version was made from, named from `names` (version id → name); null when it was made from neither. */
export function cvVersionParent(version: Pick<CvVersionSummary, "parentId" | "fromMasterProfile">, names: Map<number, string>): CvVersionParent | null {
  if (version.fromMasterProfile) return { kind: "master-profile", name: "Master profile" };
  if (version.parentId === null) return null;
  return { kind: "version", id: version.parentId, name: names.get(version.parentId) ?? `#${version.parentId}` };
}

/** A row of the versions page. */
export type CvVersionOverviewItem = CvVersionSummary & {
  parent: CvVersionParent | null;
  /** Used by an application, so it can no longer be edited in place. */
  inUse: boolean;
};

/** Every version, newest first, with its parent's name and whether an application uses it. */
export function cvVersionOverview(db: Db): CvVersionOverviewItem[] {
  const versions = listCvVersions(db);
  const names = new Map(versions.map((v) => [v.id, v.name]));
  return versions.reverse().map((version) => ({
    ...version,
    parent: cvVersionParent(version, names),
    inUse: isCvVersionInUse(db, version.id),
  }));
}

/** A version's editable details: its name and the role it is tailored for. */
export type CvVersionDetails = { name: string; targetRole: string };

/** The details failed validation; nothing was saved. */
export class CvVersionDetailsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CvVersionDetailsError";
  }
}

/** The version is used by an application, so it is fixed: duplicate it to make changes. */
export class CvVersionInUseError extends Error {
  constructor(readonly id: number) {
    super(`CV version ${id} is used by an application and can no longer be edited. Duplicate it to make changes.`);
    this.name = "CvVersionInUseError";
  }
}

/**
 * Whether an application uses (or once used) this version, which fixes it in place: check this before any
 * in-place edit and throw `CvVersionInUseError`. The database also refuses such an update (a trigger), as a backstop.
 */
export function isCvVersionInUse(db: Db, id: number): boolean {
  return db.select().from(lockedCvVersions).where(eq(lockedCvVersions.cvVersionId, id)).get() !== undefined;
}

/**
 * Set a version's name and target role (both trimmed; a blank target role clears it).
 * Throws `CvVersionDetailsError` for a blank name and `CvVersionInUseError` once an application uses the version.
 */
export function updateCvVersionDetails(db: Db, id: number, details: CvVersionDetails): CvVersion {
  const name = details.name.trim();
  if (!name) throw new CvVersionDetailsError("Give the version a name.");
  requireCvVersion(db, id);
  if (isCvVersionInUse(db, id)) throw new CvVersionInUseError(id);
  return db
    .update(cvVersions)
    .set({ name, targetRole: details.targetRole.trim() || null, updatedAt: new Date() })
    .where(eq(cvVersions.id, id))
    .returning()
    .get();
}

/**
 * Replace a version's CV in place, keeping its name, target role and parent. This is the editor's one save path.
 * Throws `CvValidationError` (same schema as the CLI), `CvVersionNotFoundError`, or `CvVersionInUseError` once an
 * application uses the version.
 */
export function updateCvVersionContent(db: Db, id: number, input: CvInput): CvVersion {
  const parsed = parseCv(input);
  if (!parsed.success) throw new CvValidationError(parsed.issues);
  requireCvVersion(db, id);
  if (isCvVersionInUse(db, id)) throw new CvVersionInUseError(id);
  return db.update(cvVersions).set({ cv: parsed.cv, updatedAt: new Date() }).where(eq(cvVersions.id, id)).returning().get();
}

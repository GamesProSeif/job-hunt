import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { searchPreferences } from "@/db/schema";
import { CvVersionNotFoundError } from "@/cv/manage-versions";
import { getCvVersion } from "@/cv/versions";
import { locationTargetsSchema, type LocationTarget } from "./locations";

/** What the leads agent searches for. */
export type SearchPreferences = {
  targetRoles: string[];
  /** Where to look for work, most preferred first. Saved preferences have at least one. */
  locationTargets: LocationTarget[];
  /** An IANA time zone, e.g. "Europe/London". */
  timezone: string;
  excludedCompanies: string[];
  /** The CV version leads are matched against; null for the newest version. */
  baseCvVersionId: number | null;
};

export type SearchPreferencesField = keyof SearchPreferences;
/**
 * One invalid field. For a problem in one location target, `index` is the target's position and `subfield` the part
 * of it at fault ("kind", "worldwide", "regions", "countries", "country", "city", "workModes", "minAmount", "minCurrency" or "minPeriod").
 */
export type SearchPreferencesIssue = { field: SearchPreferencesField; message: string; index?: number; subfield?: string };

/** The preferences failed validation; `issues` names each offending field. Nothing was saved. */
export class SearchPreferencesValidationError extends Error {
  readonly issues: SearchPreferencesIssue[];

  constructor(issues: SearchPreferencesIssue[]) {
    super(
      `Invalid search preferences:\n${issues
        .map((i) => `  ${i.field}${i.index === undefined ? "" : `[${i.index}]`}: ${i.message}`)
        .join("\n")}`,
    );
    this.name = "SearchPreferencesValidationError";
    this.issues = issues;
  }
}

/** The preferences until the user saves their own: no roles, no location targets, the system's time zone. */
export const DEFAULT_SEARCH_PREFERENCES: SearchPreferences = {
  targetRoles: [],
  locationTargets: [],
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  excludedCompanies: [],
  baseCvVersionId: null,
};

/** The id of the one preferences row. */
const PREFERENCES_ROW_ID = 1;

function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** Trimmed, without blanks or case-insensitive repeats. */
const textList = z.array(z.string()).transform((items) => {
  const seen = new Set<string>();
  return items
    .map((item) => item.trim())
    .filter((item) => {
      const key = item.toLowerCase();
      if (!item || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
});

const preferencesSchema = z.object({
  targetRoles: textList.refine((roles) => roles.length > 0, "Give at least one target role."),
  locationTargets: locationTargetsSchema,
  timezone: z.string().trim().refine(isTimeZone, "Give a time zone such as Europe/London."),
  excludedCompanies: textList,
  baseCvVersionId: z.number({ error: "Pick an existing CV version." }).int("Pick an existing CV version.").positive("Pick an existing CV version.").nullable(),
});

/** The part of a location target an issue's path points at, as the form names it. */
function subfieldOf(path: PropertyKey[]): string | undefined {
  const [, key, nested] = path;
  if (key === "minSalary") return nested === "currency" ? "minCurrency" : nested === "period" ? "minPeriod" : "minAmount";
  return typeof key === "string" ? key : undefined;
}

function toIssue(issue: { path: PropertyKey[]; message: string }): SearchPreferencesIssue {
  const field = issue.path[0] as SearchPreferencesField;
  const index = field === "locationTargets" && typeof issue.path[1] === "number" ? issue.path[1] : undefined;
  if (index === undefined) return { field, message: issue.message };
  return { field, index, subfield: subfieldOf(issue.path.slice(1)), message: issue.message };
}

/** Whether `preferences` would save: at least one target role and one location target, and every field valid. */
export function isSearchPreferencesComplete(preferences: SearchPreferences): boolean {
  return preferencesSchema.safeParse(preferences).success;
}

/** The saved search preferences, or the defaults before any are saved. */
export function getSearchPreferences(db: Db): SearchPreferences {
  const row = db.select().from(searchPreferences).where(eq(searchPreferences.id, PREFERENCES_ROW_ID)).get();
  if (!row) return DEFAULT_SEARCH_PREFERENCES;
  const { targetRoles, locationTargets, timezone, excludedCompanies, baseCvVersionId } = row;
  return { targetRoles, locationTargets, timezone, excludedCompanies, baseCvVersionId };
}

/**
 * Replace the search preferences. Throws `SearchPreferencesValidationError` for invalid fields,
 * `CvVersionNotFoundError` for an unknown default CV version.
 */
export function saveSearchPreferences(db: Db, input: SearchPreferences): SearchPreferences {
  const parsed = preferencesSchema.safeParse(input);
  if (!parsed.success) {
    throw new SearchPreferencesValidationError(parsed.error.issues.map(toIssue));
  }
  const values = parsed.data;
  if (values.baseCvVersionId !== null && !getCvVersion(db, values.baseCvVersionId)) {
    throw new CvVersionNotFoundError(values.baseCvVersionId);
  }
  const row = { ...values, updatedAt: new Date() };
  db.insert(searchPreferences)
    .values({ id: PREFERENCES_ROW_ID, ...row })
    .onConflictDoUpdate({ target: searchPreferences.id, set: row })
    .run();
  return values;
}

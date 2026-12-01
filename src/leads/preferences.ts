import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { searchPreferences } from "@/db/schema";
import { CvVersionNotFoundError } from "@/cv/manage-versions";
import { getCvVersion } from "@/cv/versions";
import { REMOTE_SCOPES, type RemoteScope } from "./schema";

/** What the leads agent searches for. */
export type SearchPreferences = {
  targetRoles: string[];
  remoteScopes: RemoteScope[];
  /** An IANA time zone, e.g. "Europe/London". */
  timezone: string;
  /** Minimum yearly salary in US dollars; null for no minimum. */
  minSalaryUsd: number | null;
  excludedCompanies: string[];
  /** The CV version leads are matched against; null for the newest version. */
  baseCvVersionId: number | null;
};

export type SearchPreferencesField = keyof SearchPreferences;
export type SearchPreferencesIssue = { field: SearchPreferencesField; message: string };

/** The preferences failed validation; `issues` names each offending field. Nothing was saved. */
export class SearchPreferencesValidationError extends Error {
  readonly issues: SearchPreferencesIssue[];

  constructor(issues: SearchPreferencesIssue[]) {
    super(`Invalid search preferences:\n${issues.map((i) => `  ${i.field}: ${i.message}`).join("\n")}`);
    this.name = "SearchPreferencesValidationError";
    this.issues = issues;
  }
}

/** The preferences until the user saves their own: no roles, no remote scopes, the system's time zone. */
export const DEFAULT_SEARCH_PREFERENCES: SearchPreferences = {
  targetRoles: [],
  remoteScopes: [],
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  minSalaryUsd: null,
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
  remoteScopes: z
    .array(z.enum(REMOTE_SCOPES, { error: "Pick worldwide, EMEA or Gulf." }))
    .min(1, "Pick at least one remote scope.")
    .transform((scopes) => REMOTE_SCOPES.filter((scope) => scopes.includes(scope))),
  timezone: z.string().trim().refine(isTimeZone, "Give a time zone such as Europe/London."),
  minSalaryUsd: z
    .number({ error: "Give the minimum salary as a whole number of US dollars." })
    .int("Give the minimum salary as a whole number of US dollars.")
    .min(0, "Give the minimum salary as a whole number of US dollars.")
    .nullable(),
  excludedCompanies: textList,
  baseCvVersionId: z.number({ error: "Pick an existing CV version." }).int("Pick an existing CV version.").positive("Pick an existing CV version.").nullable(),
});

/** The saved search preferences, or the defaults before any are saved. */
export function getSearchPreferences(db: Db): SearchPreferences {
  const row = db.select().from(searchPreferences).where(eq(searchPreferences.id, PREFERENCES_ROW_ID)).get();
  if (!row) return DEFAULT_SEARCH_PREFERENCES;
  const { targetRoles, remoteScopes, timezone, minSalaryUsd, excludedCompanies, baseCvVersionId } = row;
  return { targetRoles, remoteScopes, timezone, minSalaryUsd, excludedCompanies, baseCvVersionId };
}

/**
 * Replace the search preferences. Throws `SearchPreferencesValidationError` for invalid fields,
 * `CvVersionNotFoundError` for an unknown base CV version.
 */
export function saveSearchPreferences(db: Db, input: SearchPreferences): SearchPreferences {
  const parsed = preferencesSchema.safeParse(input);
  if (!parsed.success) {
    throw new SearchPreferencesValidationError(
      parsed.error.issues.map((issue) => ({ field: issue.path[0] as SearchPreferencesField, message: issue.message })),
    );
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

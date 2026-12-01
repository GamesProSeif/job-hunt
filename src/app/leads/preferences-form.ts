import type { SearchPreferences } from "@/leads/preferences";
import type { RemoteScope } from "@/leads/schema";

/** The preferences form's fields as typed: lists one entry per line, "" for no salary minimum or the newest CV. */
export type PreferencesFormValues = {
  targetRoles: string;
  remoteScopes: string[];
  timezone: string;
  minSalaryUsd: string;
  excludedCompanies: string;
  baseCvVersionId: string;
};

/** The form's starting values for saved preferences. */
export function toFormValues(preferences: SearchPreferences): PreferencesFormValues {
  return {
    targetRoles: preferences.targetRoles.join("\n"),
    remoteScopes: preferences.remoteScopes,
    timezone: preferences.timezone,
    minSalaryUsd: preferences.minSalaryUsd === null ? "" : String(preferences.minSalaryUsd),
    excludedCompanies: preferences.excludedCompanies.join("\n"),
    baseCvVersionId: preferences.baseCvVersionId === null ? "" : String(preferences.baseCvVersionId),
  };
}

/** The submitted form's values. */
export function readFormValues(formData: FormData): PreferencesFormValues {
  const field = (name: keyof PreferencesFormValues) => String(formData.get(name) ?? "");
  return {
    targetRoles: field("targetRoles"),
    remoteScopes: formData.getAll("remoteScopes").map(String),
    timezone: field("timezone"),
    minSalaryUsd: field("minSalaryUsd"),
    excludedCompanies: field("excludedCompanies"),
    baseCvVersionId: field("baseCvVersionId"),
  };
}

const lines = (text: string) => text.split(/\r?\n/);

/** The preferences the form's values describe, unchecked: `saveSearchPreferences` validates them. */
export function toPreferences(values: PreferencesFormValues): SearchPreferences {
  const salary = values.minSalaryUsd.replace(/[\s,]/g, "");
  return {
    targetRoles: lines(values.targetRoles),
    remoteScopes: values.remoteScopes as RemoteScope[],
    timezone: values.timezone,
    minSalaryUsd: salary === "" ? null : Number(salary),
    excludedCompanies: lines(values.excludedCompanies),
    baseCvVersionId: values.baseCvVersionId === "" ? null : Number(values.baseCvVersionId),
  };
}

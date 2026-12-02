import type { LocationTarget, OfficeWorkMode, SalaryPeriod } from "@/leads/locations";
import type { SearchPreferences } from "@/leads/preferences";

/** The work modes a country or city card offers: one, or both. */
export type WorkModesChoice = "both" | OfficeWorkMode;

/** One location target card's fields as typed: every kind's fields at once, and "" for a minimum's amount or currency not given. */
export type TargetFormValue = {
  kind: "remote" | "country" | "city";
  worldwide: boolean;
  regions: string[];
  countries: string[];
  country: string;
  city: string;
  workModes: WorkModesChoice;
  minAmount: string;
  minCurrency: string;
  minPeriod: SalaryPeriod;
};

/** The preferences form's fields as typed: lists one entry per line, "" for the newest CV. */
export type PreferencesFormValues = {
  targetRoles: string;
  locationTargets: TargetFormValue[];
  timezone: string;
  excludedCompanies: string;
  baseCvVersionId: string;
};

/** A new card of `kind`. A remote card starts on Worldwide, so it is valid as it stands. */
export function blankTarget(kind: TargetFormValue["kind"]): TargetFormValue {
  return {
    kind,
    worldwide: kind === "remote",
    regions: [],
    countries: [],
    country: "",
    city: "",
    workModes: "both",
    minAmount: "",
    minCurrency: "",
    minPeriod: "year",
  };
}

const toChoice = (modes: OfficeWorkMode[]): WorkModesChoice => (modes.length === 1 ? modes[0] : "both");
const toModes = (choice: WorkModesChoice): OfficeWorkMode[] => (choice === "both" ? ["on-site", "hybrid"] : [choice]);

function toTargetFormValue(target: LocationTarget): TargetFormValue {
  const form: TargetFormValue = {
    ...blankTarget(target.kind),
    minAmount: target.minSalary ? String(target.minSalary.amount) : "",
    minCurrency: target.minSalary?.currency ?? "",
    minPeriod: target.minSalary?.period ?? "year",
  };
  if (target.kind === "remote") return { ...form, worldwide: target.worldwide, regions: target.regions, countries: target.countries };
  if (target.kind === "country") return { ...form, country: target.country, workModes: toChoice(target.workModes) };
  return { ...form, country: target.country, city: target.city, workModes: toChoice(target.workModes) };
}

/** The form's starting values for saved preferences. */
export function toFormValues(preferences: SearchPreferences): PreferencesFormValues {
  return {
    targetRoles: preferences.targetRoles.join("\n"),
    locationTargets: preferences.locationTargets.map(toTargetFormValue),
    timezone: preferences.timezone,
    excludedCompanies: preferences.excludedCompanies.join("\n"),
    baseCvVersionId: preferences.baseCvVersionId === null ? "" : String(preferences.baseCvVersionId),
  };
}

/** The targets the form submitted as JSON in one field; none when it cannot be read. */
function readTargets(json: string): TargetFormValue[] {
  try {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed) ? (parsed as TargetFormValue[]) : [];
  } catch {
    return [];
  }
}

/** The submitted form's values. */
export function readFormValues(formData: FormData): PreferencesFormValues {
  const field = (name: Exclude<keyof PreferencesFormValues, "locationTargets">) => String(formData.get(name) ?? "");
  return {
    targetRoles: field("targetRoles"),
    locationTargets: readTargets(String(formData.get("locationTargets") ?? "")),
    timezone: field("timezone"),
    excludedCompanies: field("excludedCompanies"),
    baseCvVersionId: field("baseCvVersionId"),
  };
}

const lines = (text: string) => text.split(/\r?\n/);

/** The target a card describes, unchecked: only the fields of its kind, and the minimum only when an amount is given. */
export function toTarget(form: TargetFormValue): LocationTarget {
  const amount = String(form.minAmount ?? "").replace(/[\s,]/g, "");
  const minSalary = amount === "" ? {} : { minSalary: { amount: Number(amount), currency: form.minCurrency, period: form.minPeriod } };
  if (form.kind === "remote") return { kind: "remote", worldwide: form.worldwide, regions: form.regions, countries: form.countries, ...minSalary } as LocationTarget;
  if (form.kind === "country") return { kind: "country", country: form.country, workModes: toModes(form.workModes), ...minSalary } as LocationTarget;
  if (form.kind === "city") return { kind: "city", country: form.country, city: form.city, workModes: toModes(form.workModes), ...minSalary } as LocationTarget;
  // An unknown kind (a hand-made request): left as it is, for the save to reject.
  return form as unknown as LocationTarget;
}

/** The preferences the form's values describe, unchecked: `saveSearchPreferences` validates them. */
export function toPreferences(values: PreferencesFormValues): SearchPreferences {
  return {
    targetRoles: lines(values.targetRoles),
    locationTargets: values.locationTargets.map(toTarget),
    timezone: values.timezone,
    excludedCompanies: lines(values.excludedCompanies),
    baseCvVersionId: values.baseCvVersionId === "" ? null : Number(values.baseCvVersionId),
  };
}

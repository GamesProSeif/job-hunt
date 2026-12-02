import { z } from "zod";
import { WORK_MODE_LABELS } from "./schema";

/** The named areas a remote target may allow work from. Labels only: the app keeps no list of their countries. */
export const REGIONS = ["Europe", "EMEA", "MENA", "Gulf (GCC)", "Africa", "North America", "Latin America", "APAC"] as const;
export type Region = (typeof REGIONS)[number];

/** The ISO 3166-1 alpha-2 codes. */
export const COUNTRY_CODES = [
  "AD", "AE", "AF", "AG", "AI", "AL", "AM", "AO", "AQ", "AR", "AS", "AT", "AU", "AW", "AX", "AZ",
  "BA", "BB", "BD", "BE", "BF", "BG", "BH", "BI", "BJ", "BL", "BM", "BN", "BO", "BQ", "BR", "BS", "BT", "BV", "BW", "BY", "BZ",
  "CA", "CC", "CD", "CF", "CG", "CH", "CI", "CK", "CL", "CM", "CN", "CO", "CR", "CU", "CV", "CW", "CX", "CY", "CZ",
  "DE", "DJ", "DK", "DM", "DO", "DZ", "EC", "EE", "EG", "EH", "ER", "ES", "ET", "FI", "FJ", "FK", "FM", "FO", "FR",
  "GA", "GB", "GD", "GE", "GF", "GG", "GH", "GI", "GL", "GM", "GN", "GP", "GQ", "GR", "GS", "GT", "GU", "GW", "GY",
  "HK", "HM", "HN", "HR", "HT", "HU", "ID", "IE", "IL", "IM", "IN", "IO", "IQ", "IR", "IS", "IT", "JE", "JM", "JO", "JP",
  "KE", "KG", "KH", "KI", "KM", "KN", "KP", "KR", "KW", "KY", "KZ", "LA", "LB", "LC", "LI", "LK", "LR", "LS", "LT", "LU", "LV", "LY",
  "MA", "MC", "MD", "ME", "MF", "MG", "MH", "MK", "ML", "MM", "MN", "MO", "MP", "MQ", "MR", "MS", "MT", "MU", "MV", "MW", "MX", "MY", "MZ",
  "NA", "NC", "NE", "NF", "NG", "NI", "NL", "NO", "NP", "NR", "NU", "NZ", "OM",
  "PA", "PE", "PF", "PG", "PH", "PK", "PL", "PM", "PN", "PR", "PS", "PT", "PW", "PY", "QA", "RE", "RO", "RS", "RU", "RW",
  "SA", "SB", "SC", "SD", "SE", "SG", "SH", "SI", "SJ", "SK", "SL", "SM", "SN", "SO", "SR", "SS", "ST", "SV", "SX", "SY", "SZ",
  "TC", "TD", "TF", "TG", "TH", "TJ", "TK", "TL", "TM", "TN", "TO", "TR", "TT", "TV", "TW", "TZ",
  "UA", "UG", "UM", "US", "UY", "UZ", "VA", "VC", "VE", "VG", "VI", "VN", "VU", "WF", "WS", "YE", "YT", "ZA", "ZM", "ZW",
] as const;
export type CountryCode = (typeof COUNTRY_CODES)[number];

const countryNames = new Intl.DisplayNames(["en"], { type: "region" });
const currencyNames = new Intl.DisplayNames(["en"], { type: "currency" });

/** A country's English display name, e.g. "Germany" for "DE". */
export function countryName(code: string): string {
  return countryNames.of(code) ?? code;
}

/** The ISO 4217 currency codes the platform knows. */
export const CURRENCIES: readonly string[] = Intl.supportedValuesOf("currency");

/** A currency's English display name, e.g. "US Dollar" for "USD". */
export function currencyName(code: string): string {
  return currencyNames.of(code) ?? code;
}

/** The ways an on-site or hybrid target can be worked. */
export const OFFICE_WORK_MODES = ["on-site", "hybrid"] as const;
export type OfficeWorkMode = (typeof OFFICE_WORK_MODES)[number];

/** The pay periods a minimum salary can be given per. */
export const SALARY_PERIODS = ["year", "month"] as const;
export type SalaryPeriod = (typeof SALARY_PERIODS)[number];

/** A minimum salary: an amount in a currency, per year or per month. */
export type MinSalary = { amount: number; currency: string; period: SalaryPeriod };

/**
 * One place the person is looking for work. A remote target is either worldwide, or limited to regions and/or
 * countries, never both; a city target covers the city and its metropolitan area, not nearby cities.
 */
export type LocationTarget = (
  | { kind: "remote"; worldwide: boolean; regions: Region[]; countries: CountryCode[] }
  | { kind: "country"; country: CountryCode; workModes: OfficeWorkMode[] }
  | { kind: "city"; country: CountryCode; city: string; workModes: OfficeWorkMode[] }
) & { minSalary?: MinSalary };

/** The generated name of a target, e.g. "Remote · EMEA, Germany" or "Hybrid · Berlin, Germany". The minimum is not part of it. */
export function targetLabel(target: LocationTarget): string {
  if (target.kind === "remote") {
    const places = target.worldwide ? ["Worldwide"] : [...target.regions, ...target.countries.map(countryName)];
    return `Remote · ${places.join(", ")}`;
  }
  const modes = OFFICE_WORK_MODES.filter((mode) => target.workModes.includes(mode))
    .map((mode) => WORK_MODE_LABELS[mode])
    .join("/");
  const place = target.kind === "city" ? `${target.city}, ${countryName(target.country)}` : countryName(target.country);
  return `${modes} · ${place}`;
}

const countryCode = z.enum(COUNTRY_CODES, { error: "Pick a country from the list." });
const workModes = z
  .array(z.enum(OFFICE_WORK_MODES, { error: "Pick on-site, hybrid or both." }), { error: "Pick on-site, hybrid or both." })
  .min(1, "Pick on-site, hybrid or both.")
  .transform((modes) => OFFICE_WORK_MODES.filter((mode) => modes.includes(mode)));

const MIN_SALARY_AMOUNT_ERROR = "Give the minimum as a positive whole number.";

const minSalary = z
  .object({
    amount: z.number({ error: MIN_SALARY_AMOUNT_ERROR }).int(MIN_SALARY_AMOUNT_ERROR).positive(MIN_SALARY_AMOUNT_ERROR),
    currency: z
      .string({ error: "Pick a currency for the minimum." })
      .refine((code) => CURRENCIES.includes(code), "Pick a currency for the minimum."),
    period: z.enum(SALARY_PERIODS, { error: "Pick per year or per month." }).default("year"),
  })
  .optional();

/** Unique, in the given order. */
const unique = <T>(items: T[]): T[] => [...new Set(items)];

const remoteTarget = z
  .object({
    kind: z.literal("remote"),
    worldwide: z.boolean({ error: "Pick Worldwide or choose where from." }),
    regions: z
      .array(z.enum(REGIONS, { error: "Pick a region from the list." }), { error: "Pick a region from the list." })
      .transform((regions) => REGIONS.filter((region) => regions.includes(region))),
    countries: z.array(countryCode, { error: "Pick a country from the list." }).transform(unique),
    minSalary,
  })
  .superRefine((target, ctx) => {
    const places = target.regions.length + target.countries.length;
    if (target.worldwide && places > 0) {
      ctx.addIssue({ code: "custom", path: ["worldwide"], message: "Pick Worldwide, or regions and countries, not both." });
    } else if (!target.worldwide && places === 0) {
      ctx.addIssue({ code: "custom", path: ["regions"], message: "Pick Worldwide, or at least one region or country." });
    }
  });

const countryTarget = z.object({ kind: z.literal("country"), country: countryCode, workModes, minSalary });

const cityTarget = z.object({
  kind: z.literal("city"),
  country: countryCode,
  city: z.string({ error: "Give the city." }).trim().min(1, "Give the city."),
  workModes,
  minSalary,
});

/** Targets whose key matches are exact duplicates: the same place, work modes and minimum (countries in any order). */
function targetKey(target: LocationTarget): string {
  return JSON.stringify(target.kind === "remote" ? { ...target, countries: [...target.countries].sort() } : target);
}

/** The ordered list of targets, at least one, validated, tidied (regions in list order, no repeats) and without exact duplicates. */
export const locationTargetsSchema = z
  .array(
    z.discriminatedUnion("kind", [remoteTarget, countryTarget, cityTarget], { error: "Pick Remote, Country or City." }),
    { error: "Add at least one location target." },
  )
  .min(1, "Add at least one location target.")
  .transform((targets): LocationTarget[] => {
    const seen = new Set<string>();
    return (targets as LocationTarget[]).filter((target) => {
      const key = targetKey(target);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  });

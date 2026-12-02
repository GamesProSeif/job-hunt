import { describe, expect, it } from "vitest";
import { DEFAULT_SEARCH_PREFERENCES, type SearchPreferences } from "@/leads/preferences";
import { blankTarget, readFormValues, toFormValues, toPreferences, type TargetFormValue } from "./preferences-form";

const saved: SearchPreferences = {
  ...DEFAULT_SEARCH_PREFERENCES,
  targetRoles: ["AI Engineer"],
  excludedCompanies: ["Globex"],
  locationTargets: [
    { kind: "remote", worldwide: false, regions: ["EMEA"], countries: ["DE"], minSalary: { amount: 90000, currency: "USD", period: "year" } },
    { kind: "country", country: "EG", workModes: ["on-site"], minSalary: { amount: 25000, currency: "EGP", period: "month" } },
    { kind: "city", country: "AE", city: "Dubai", workModes: ["on-site", "hybrid"] },
  ],
};

describe("the preferences form's values", () => {
  it("describe the saved preferences and turn back into them", () => {
    expect(toPreferences(toFormValues(saved))).toEqual(saved);
  });

  it("show each target's fields as typed", () => {
    const [remote, country, city] = toFormValues(saved).locationTargets;

    expect(remote).toMatchObject({ kind: "remote", worldwide: false, regions: ["EMEA"], countries: ["DE"], minAmount: "90000", minCurrency: "USD", minPeriod: "year" });
    expect(country).toMatchObject({ kind: "country", country: "EG", workModes: "on-site", minAmount: "25000", minCurrency: "EGP", minPeriod: "month" });
    expect(city).toMatchObject({ kind: "city", country: "AE", city: "Dubai", workModes: "both" });
  });

  it("are read from the submitted form, with the targets as JSON", () => {
    const formData = new FormData();
    formData.set("locationTargets", JSON.stringify([blankTarget("city")]));

    expect(readFormValues(formData).locationTargets).toEqual([blankTarget("city")]);
  });

  it("read an unreadable targets field as no targets", () => {
    const formData = new FormData();
    formData.set("locationTargets", "{oops");

    expect(readFormValues(formData).locationTargets).toEqual([]);
  });

  it("ignore the fields of other kinds, and take the amount with spaces and commas", () => {
    const stray: TargetFormValue = { ...blankTarget("country"), country: "DE", city: "Berlin", regions: ["EMEA"], minAmount: "60 000", minCurrency: "EUR", minPeriod: "month" };

    const [target] = toPreferences({ ...toFormValues(saved), locationTargets: [stray] }).locationTargets;

    expect(target).toEqual({ kind: "country", country: "DE", workModes: ["on-site", "hybrid"], minSalary: { amount: 60000, currency: "EUR", period: "month" } });
  });

  it("give no minimum when the amount is blank, whatever the currency", () => {
    const blank: TargetFormValue = { ...blankTarget("remote"), worldwide: true, minCurrency: "USD" };

    const [target] = toPreferences({ ...toFormValues(saved), locationTargets: [blank] }).locationTargets;

    expect(target).toEqual({ kind: "remote", worldwide: true, regions: [], countries: [] });
  });

  it("keep an amount that is not a number, for the save to reject", () => {
    const typo: TargetFormValue = { ...blankTarget("remote"), worldwide: true, minAmount: "lots", minCurrency: "USD" };

    const [target] = toPreferences({ ...toFormValues(saved), locationTargets: [typo] }).locationTargets;

    expect(target.minSalary?.amount).toBeNaN();
  });
});

import { describe, expect, it } from "vitest";
import { COUNTRY_CODES, countryName, CURRENCIES, REGIONS, targetLabel, type LocationTarget } from "./locations";

const remote = (extra: Partial<Extract<LocationTarget, { kind: "remote" }>> = {}): LocationTarget => ({
  kind: "remote",
  worldwide: false,
  regions: [],
  countries: [],
  ...extra,
});

describe("a location target's label", () => {
  it("names a worldwide remote target", () => {
    expect(targetLabel(remote({ worldwide: true }))).toBe("Remote · Worldwide");
  });

  it("lists a remote target's regions, then its countries", () => {
    expect(targetLabel(remote({ regions: ["EMEA"], countries: ["DE"] }))).toBe("Remote · EMEA, Germany");
    expect(targetLabel(remote({ regions: ["Europe", "Gulf (GCC)"], countries: ["EG", "US"] }))).toBe(
      "Remote · Europe, Gulf (GCC), Egypt, United States",
    );
  });

  it("names the work modes a country target accepts", () => {
    expect(targetLabel({ kind: "country", country: "DE", workModes: ["on-site", "hybrid"] })).toBe("On-site/Hybrid · Germany");
    expect(targetLabel({ kind: "country", country: "DE", workModes: ["hybrid"] })).toBe("Hybrid · Germany");
    expect(targetLabel({ kind: "country", country: "DE", workModes: ["on-site"] })).toBe("On-site · Germany");
  });

  it("names a city target by its city and country", () => {
    expect(targetLabel({ kind: "city", country: "DE", city: "Berlin", workModes: ["hybrid"] })).toBe("Hybrid · Berlin, Germany");
  });

  it("leaves the minimum salary out", () => {
    expect(targetLabel({ ...remote({ worldwide: true }), minSalary: { amount: 60000, currency: "USD", period: "year" } })).toBe("Remote · Worldwide");
  });
});

describe("the choices", () => {
  it("offer the eight regions", () => {
    expect(REGIONS).toEqual(["Europe", "EMEA", "MENA", "Gulf (GCC)", "Africa", "North America", "Latin America", "APAC"]);
  });

  it("offer every ISO 3166-1 country, each with a display name", () => {
    expect(COUNTRY_CODES).toHaveLength(249);
    for (const code of COUNTRY_CODES) expect(countryName(code), code).not.toBe(code);
    expect(countryName("EG")).toBe("Egypt");
  });

  it("offer the currencies the platform knows", () => {
    expect(CURRENCIES).toContain("USD");
    expect(CURRENCIES).toContain("EUR");
  });
});

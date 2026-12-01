import { describe, expect, it } from "vitest";
import { parseLeads, type ParsedLeads } from "./schema";

/** The valid leads and dropped ones of usable output. */
function usable(parsed: ParsedLeads) {
  if (!parsed.usable) throw new Error(`unusable output: ${parsed.error}`);
  return { leads: parsed.leads.map(({ lead }) => lead), indexes: parsed.leads.map(({ index }) => index), dropped: parsed.dropped };
}

const lead = {
  company: "Acme",
  role: "AI Engineer",
  postingUrl: "https://acme.example/jobs/42",
  remoteScope: "EMEA",
  salary: "$90k-$120k",
  fitScore: 82,
  rationale: "TypeScript and LLM product work, EMEA hours.",
  source: "Wellfound",
};

describe("validating the agent's leads", () => {
  it("keeps valid leads, trimming text and treating a blank salary as unknown", () => {
    const { leads, dropped } = usable(parseLeads([lead, { ...lead, company: "  Beta  ", salary: " ", postingUrl: "https://beta.example/1" }]));

    expect(dropped).toEqual([]);
    expect(leads).toEqual([lead, { ...lead, company: "Beta", salary: null, postingUrl: "https://beta.example/1" }]);
  });

  it("accepts a missing salary as unknown", () => {
    const withoutSalary: Partial<typeof lead> = { ...lead };
    delete withoutSalary.salary;
    expect(usable(parseLeads([withoutSalary])).leads).toEqual([{ ...lead, salary: null }]);
  });

  it("drops each invalid lead and reports why, keeping the rest", () => {
    const { leads, indexes, dropped } = usable(
      parseLeads([{ ...lead, postingUrl: "not a url" }, lead, { ...lead, fitScore: 140, company: "" }, "a string"]),
    );

    expect(leads).toEqual([lead]);
    expect(indexes).toEqual([1]);
    expect(dropped).toEqual([
      { index: 0, label: "Acme: AI Engineer", reasons: ["postingUrl: Give the posting's full URL, starting with https://."] },
      { index: 2, label: "AI Engineer", reasons: ["company: Give the company.", "fitScore: Give a fit score from 0 to 100."] },
      { index: 3, label: "Lead 4", reasons: ["The lead is not an object."] },
    ]);
  });

  it("reads the leads from an object holding them under `leads`", () => {
    expect(usable(parseLeads({ leads: [lead] })).leads).toEqual([lead]);
  });

  it("rounds a fractional fit score", () => {
    expect(usable(parseLeads([{ ...lead, fitScore: 81.6 }])).leads[0].fitScore).toBe(82);
  });

  it("reports output that is not a list of leads at all", () => {
    expect(parseLeads({ leads: "nope" })).toEqual({ usable: false, error: "The agent did not return a list of leads." });
  });
});

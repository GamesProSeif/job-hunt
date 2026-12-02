import { beforeEach, describe, expect, it } from "vitest";
import { createSampleCvVersion } from "@/cv/test-fixtures";
import { sampleSearchPreferences } from "./test-fixtures";
import { openDb, type Db } from "@/db/client";
import { runToCompletion } from "@/runs/test-support";
import { createLeadSearchKind } from "./lead-search";
import { listLeadGroups, type LeadsAgent, type LeadsAgentInput } from "./runs";
import { createCvVersion, getCvVersion } from "@/cv/versions";
import { createApplication, getApplication } from "@/applications/applications";
import { isCvVersionInUse } from "@/cv/manage-versions";
import { saveSearchPreferences } from "./preferences";
import { convertLead, dismissLead, LeadNotFoundError, type JobDescriptionFetcher } from "./triage";

let db: Db;
beforeEach(() => {
  db = openDb(":memory:");
  createSampleCvVersion(db);
  saveSearchPreferences(db, sampleSearchPreferences);
});

const acme = {
  company: "Acme",
  role: "AI Engineer",
  postingUrl: "https://acme.example/jobs/42",
  location: "Remote, Europe",
  workMode: "remote",
  targetIndex: 0,
  salary: "$90k-$120k",
  fitScore: 70,
  rationale: "LLM product work.",
  source: "Wellfound",
};
const beta = { ...acme, company: "Beta", postingUrl: "https://beta.example/jobs/1", fitScore: 90 };

/** An agent that returns `output` and remembers what it was asked. */
function agentReturning(output: unknown): LeadsAgent & { calls: LeadsAgentInput[] } {
  const calls: LeadsAgentInput[] = [];
  return Object.assign(async (input: LeadsAgentInput) => (calls.push(input), output), { calls });
}

async function runLeadsSearch(agent: LeadsAgent) {
  return runToCompletion(db, createLeadSearchKind(agent));
}

const listedCompanies = () => listLeadGroups(db).flatMap((group) => group.leads.map((lead) => lead.company));

function leadId(company: string): number {
  return listLeadGroups(db).flatMap((group) => group.leads).find((lead) => lead.company === company)!.id;
}

describe("dismissing a lead", () => {
  it("hides it, and keeps it hidden when a later search finds it again", async () => {
    await runLeadsSearch(agentReturning([acme, beta]));

    dismissLead(db, leadId("Acme"));
    expect(listedCompanies()).toEqual(["Beta"]);

    await runLeadsSearch(agentReturning([{ ...acme, fitScore: 95 }]));
    expect(listedCompanies()).toEqual(["Beta"]);
  });

  it("tells later searches not to return it again", async () => {
    await runLeadsSearch(agentReturning([acme, beta]));
    dismissLead(db, leadId("Acme"));

    const agent = agentReturning([]);
    await runLeadsSearch(agent);

    expect(agent.calls[0].dismissed).toEqual([{ company: "Acme", role: "AI Engineer", postingUrl: "https://acme.example/jobs/42" }]);
  });

  it("fails for a lead that does not exist", () => {
    expect(() => dismissLead(db, 999)).toThrow(LeadNotFoundError);
  });
});

/** A job description fetcher that returns `text` (or throws it, when it is an Error) and remembers the URLs asked for. */
function fetcherReturning(text: string | null | Error): JobDescriptionFetcher & { urls: string[] } {
  const urls: string[] = [];
  return Object.assign(
    async (url: string) => {
      urls.push(url);
      if (text instanceof Error) throw text;
      return text;
    },
    { urls },
  );
}

describe("converting a lead into an application", () => {
  it("makes a draft application with the lead's details and the job description fetched from its posting", async () => {
    await runLeadsSearch(agentReturning([acme]));
    const fetchJobDescription = fetcherReturning("Build LLM features.");

    const result = await convertLead(db, leadId("Acme"), { fetchJobDescription, today: "2026-12-01" });

    expect(fetchJobDescription.urls).toEqual(["https://acme.example/jobs/42"]);
    expect(result.jobDescriptionFetched).toBe(true);
    expect(getApplication(db, result.application.id)).toMatchObject({
      draft: true,
      company: "Acme",
      position: "AI Engineer",
      postingUrl: "https://acme.example/jobs/42",
      channel: "Wellfound",
      appliedOn: "2026-12-01",
      jobDescription: "Build LLM features.",
      status: "applied",
    });
    expect(listLeadGroups(db)[0].leads[0].applicationId).toBe(result.application.id);
  });

  it("uses the leads search's base CV version, without locking it, so the draft is ready to tailor", async () => {
    const base = createCvVersion(db, { name: "Base", cv: getCvVersion(db, 1)!.cv });
    saveSearchPreferences(db, { ...sampleSearchPreferences, baseCvVersionId: base.id });
    await runLeadsSearch(agentReturning([acme]));

    const { application } = await convertLead(db, leadId("Acme"), { fetchJobDescription: fetcherReturning(null), today: "2026-12-01" });

    expect(application.cvVersionId).toBe(base.id);
    expect(isCvVersionInUse(db, base.id)).toBe(false);
  });

  it("leaves the job description blank when the posting cannot be read", async () => {
    await runLeadsSearch(agentReturning([acme, beta]));

    const unreadable = await convertLead(db, leadId("Acme"), { fetchJobDescription: fetcherReturning(null), today: "2026-12-01" });
    const failing = await convertLead(db, leadId("Beta"), { fetchJobDescription: fetcherReturning(new Error("timeout")), today: "2026-12-01" });

    for (const { application, jobDescriptionFetched } of [unreadable, failing]) {
      expect(jobDescriptionFetched).toBe(false);
      expect(application.jobDescription).toBe("");
    }
  });

  it("returns the existing application when the lead was already converted, without fetching again", async () => {
    await runLeadsSearch(agentReturning([acme]));
    const first = await convertLead(db, leadId("Acme"), { fetchJobDescription: fetcherReturning("JD"), today: "2026-12-01" });
    const fetchJobDescription = fetcherReturning("other JD");

    const again = await convertLead(db, leadId("Acme"), { fetchJobDescription, today: "2026-12-02" });

    expect(again.application.id).toBe(first.application.id);
    expect(fetchJobDescription.urls).toEqual([]);
  });

  it("fails for a lead that does not exist", async () => {
    await expect(convertLead(db, 999, { fetchJobDescription: fetcherReturning(null), today: "2026-12-01" })).rejects.toThrow(
      LeadNotFoundError,
    );
  });
});

describe("a lead for a company already applied to", () => {
  it("is flagged with that company's other applications, matching the name loosely", async () => {
    const earlier = createApplication(db, {
      company: "ACME, Inc.",
      position: "Backend Engineer",
      channel: "LinkedIn",
      appliedOn: "2026-11-01",
    });
    await runLeadsSearch(agentReturning([acme, beta]));
    const { application: draft } = await convertLead(db, leadId("Acme"), { fetchJobDescription: fetcherReturning(null), today: "2026-12-01" });

    const leads = listLeadGroups(db).flatMap((group) => group.leads);

    expect(leads.find((lead) => lead.company === "Acme")!.companyApplications).toEqual([
      { id: earlier.id, position: "Backend Engineer", status: "applied", draft: false },
    ]);
    expect(leads.find((lead) => lead.company === "Beta")!.companyApplications).toEqual([]);
    expect(draft.id).not.toBe(earlier.id);
  });
});

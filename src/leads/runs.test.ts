import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { createSampleCvVersion } from "@/cv/test-fixtures";
import { sampleSearchPreferences } from "./test-fixtures";
import { openDb, type Db } from "@/db/client";
import { createCvVersion, getCvVersion } from "@/cv/versions";
import { setTaskModel } from "@/agent/task-models";
import { saveSearchPreferences } from "./preferences";
import { createRunKindRegistry } from "@/runs/registry";
import { listRunEvents } from "@/runs/events";
import { createScheduler } from "@/runs/scheduler";
import { getRun, sweepInterruptedRuns } from "@/runs/store";
import { claudeCodeFound, runToCompletion } from "@/runs/test-support";
import { createLeadSearchKind } from "./lead-search";
import { foldProgress } from "./progress";
import { getLatestLeadsRun, leadSearchResult, listLeadGroups, listLeads, type LeadsAgent, type LeadsAgentInput } from "./runs";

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

/** Run a lead search with `agent` to the end, as the app's scheduler does. */
async function runLeadsSearch(db: Db, agent: LeadsAgent) {
  return runToCompletion(db, createLeadSearchKind(agent));
}

/** An agent that returns `output` and remembers what it was asked. */
function agentReturning(output: unknown): LeadsAgent & { calls: LeadsAgentInput[] } {
  const calls: LeadsAgentInput[] = [];
  return Object.assign(async (input: LeadsAgentInput) => (calls.push(input), output), { calls });
}

describe("a leads run's Claude Code and model", () => {
  it("gives the agent the Claude Code found and Sonnet by default", async () => {
    const agent = agentReturning([]);

    await runLeadsSearch(db, agent);

    expect(agent.calls[0]).toMatchObject({ executablePath: "/usr/bin/claude", model: "claude-sonnet-5-5" });
  });

  it("gives the agent the model chosen for lead search", async () => {
    setTaskModel(db, "lead-search", "claude-haiku-5-5");
    const agent = agentReturning([]);

    await runLeadsSearch(db, agent);

    expect(agent.calls[0].model).toBe("claude-haiku-5-5");
  });
});

describe("a leads run", () => {
  it("stores the agent's leads and lists them by fit score, best first", async () => {
    const run = await runLeadsSearch(db, agentReturning([acme, beta]));

    expect(run).toMatchObject({ kind: "lead-search", status: "succeeded", error: null, result: { leadsFound: 2, leadsAdded: 2, droppedLeads: [] } });
    expect(run.finishedAt).toBeInstanceOf(Date);
    expect(listLeads(db).map((lead) => [lead.company, lead.fitScore])).toEqual([
      ["Beta", 90],
      ["Acme", 70],
    ]);
    const { targetIndex, ...stored } = acme;
    expect(targetIndex).toBe(0);
    expect(listLeads(db)[1]).toMatchObject({ ...stored, matchedTarget: "Remote · Worldwide" });
  });

  it("stores each lead's location, work mode and the label of the target it matched", async () => {
    saveSearchPreferences(db, {
      ...sampleSearchPreferences,
      locationTargets: [...sampleSearchPreferences.locationTargets, { kind: "city", country: "AE", city: "Dubai", workModes: ["hybrid"] }],
    });

    await runLeadsSearch(db, agentReturning([acme, { ...beta, location: "Dubai, UAE", workMode: "hybrid", targetIndex: 1 }]));

    expect(listLeads(db).map((lead) => [lead.company, lead.location, lead.workMode, lead.matchedTarget])).toEqual([
      ["Beta", "Dubai, UAE", "hybrid", "Hybrid · Dubai, United Arab Emirates"],
      ["Acme", "Remote, Europe", "remote", "Remote · Worldwide"],
    ]);
    expect(listLeads(db)[1]).not.toHaveProperty("targetIndex");
  });

  it("drops a lead whose target index is missing or out of range", async () => {
    const withoutIndex: Partial<typeof acme> = { ...acme, company: "Gamma" };
    delete withoutIndex.targetIndex;

    const run = await runLeadsSearch(
      db,
      agentReturning([acme, withoutIndex, { ...acme, company: "Delta", targetIndex: 1 }, { ...acme, company: "Eps", targetIndex: -1 }]),
    );

    expect(run).toMatchObject({ status: "succeeded", result: { leadsFound: 1 } });
    expect(leadSearchResult(run).droppedLeads).toEqual([
      { index: 1, label: "Gamma: AI Engineer", reasons: ["Matches none of the location targets"] },
      { index: 2, label: "Delta: AI Engineer", reasons: ["Matches none of the location targets"] },
      { index: 3, label: "Eps: AI Engineer", reasons: ["Matches none of the location targets"] },
    ]);
  });

  it("gives every reason when a lead is dropped for several", async () => {
    saveSearchPreferences(db, { ...sampleSearchPreferences, excludedCompanies: ["Beta"] });

    const run = await runLeadsSearch(db, agentReturning([{ ...beta, targetIndex: 5 }]));

    expect(leadSearchResult(run).droppedLeads).toEqual([
      { index: 0, label: "Beta: AI Engineer", reasons: ["Beta is in the excluded companies.", "Matches none of the location targets"] },
    ]);
  });

  it("keeps a lead's matched target as it read when the run found it, when the targets are edited afterwards", async () => {
    await runLeadsSearch(db, agentReturning([acme]));

    saveSearchPreferences(db, { ...sampleSearchPreferences, locationTargets: [{ kind: "country", country: "DE", workModes: ["hybrid"] }] });

    expect(listLeads(db)[0].matchedTarget).toBe("Remote · Worldwide");
  });

  it("gives the agent the search preferences and the newest CV version by default", async () => {
    const newer = createCvVersion(db, { name: "CV 4.1", cv: getCvVersion(db, 1)!.cv });
    saveSearchPreferences(db, { ...sampleSearchPreferences, timezone: "Asia/Dubai" });
    const agent = agentReturning([]);

    await runLeadsSearch(db, agent);

    expect(agent.calls[0].preferences.timezone).toBe("Asia/Dubai");
    expect(agent.calls[0].cv).toEqual(newer.cv);
  });

  it("uses the base CV version named in the preferences", async () => {
    createCvVersion(db, { name: "CV 4.1 - other", cv: { ...getCvVersion(db, 1)!.cv, header: { ...getCvVersion(db, 1)!.cv.header, title: "Other" } } });
    saveSearchPreferences(db, { ...sampleSearchPreferences, baseCvVersionId: 1 });
    const agent = agentReturning([]);

    await runLeadsSearch(db, agent);

    expect(agent.calls[0].cv).toEqual(getCvVersion(db, 1)!.cv);
  });

  it("drops invalid leads and leads from excluded companies, and records why", async () => {
    saveSearchPreferences(db, { ...sampleSearchPreferences, excludedCompanies: ["beta"] });

    const run = await runLeadsSearch(db, agentReturning([acme, { ...acme, company: "Gamma", fitScore: "high" }, beta]));

    expect(run).toMatchObject({ status: "succeeded", result: { leadsFound: 1, leadsAdded: 1 } });
    expect(leadSearchResult(run).droppedLeads).toEqual([
      { index: 1, label: "Gamma: AI Engineer", reasons: ["fitScore: Give a fit score from 0 to 100."] },
      { index: 2, label: "Beta: AI Engineer", reasons: ["Beta is in the excluded companies."] },
    ]);
    expect(listLeads(db).map((lead) => lead.company)).toEqual(["Acme"]);
  });

  it("hides leads stored earlier from a company excluded since", async () => {
    await runLeadsSearch(db, agentReturning([acme, beta]));

    saveSearchPreferences(db, { ...sampleSearchPreferences, excludedCompanies: ["Beta GmbH"] });

    expect(listLeads(db).map((lead) => lead.company)).toEqual(["Acme"]);
  });

  it("fails without asking the agent when the preferences name no target role", async () => {
    const fresh = openDb(":memory:");
    createSampleCvVersion(fresh);
    const agent = agentReturning([acme]);

    const run = await runLeadsSearch(fresh, agent);

    expect(run).toMatchObject({ status: "failed", error: "Add at least one target role to the search preferences first." });
    expect(agent.calls).toHaveLength(0);
  });

  it("records the error when the agent fails, keeping earlier leads", async () => {
    await runLeadsSearch(db, agentReturning([acme]));

    const run = await runLeadsSearch(db, async () => {
      throw new Error("Web search is unavailable");
    });

    expect(run).toMatchObject({ status: "failed", error: "Web search is unavailable" });
    expect(run.finishedAt).toBeInstanceOf(Date);
    expect(getLatestLeadsRun(db)).toEqual(run);
    expect(listLeads(db)).toHaveLength(1);
  });

  it("records a failure to store the leads as the run's error, keeping the leads it dropped", async () => {
    // The table goes away while the agent searches, so only storing its leads fails.
    const agent: LeadsAgent = async () => (db.run(sql`DROP TABLE leads`), [acme, { ...acme, company: "Gamma", fitScore: "high" }]);

    const finished = await runLeadsSearch(db, agent);

    expect(finished).toMatchObject({ status: "failed", error: expect.stringMatching(/^Could not store the leads: .*no such table/) });
    expect(leadSearchResult(finished).droppedLeads).toHaveLength(1);
  });

  it("fails when the agent's output is not a list of leads", async () => {
    const run = await runLeadsSearch(db, agentReturning("Sorry, I found nothing."));

    expect(run).toMatchObject({ status: "failed", error: "The agent did not return a list of leads.", result: { leadsFound: 0, leadsAdded: 0, droppedLeads: [] } });
  });

  it("is queued, not rejected, while another lead search is active, and starts when that one finishes", async () => {
    let finishFirst!: () => void;
    const first: LeadsAgent = () => new Promise((resolve) => (finishFirst = () => resolve([acme])));
    const second = agentReturning([beta]);
    const scheduler = createScheduler({
      db,
      checkClaude: claudeCodeFound,
      kinds: createRunKindRegistry([createLeadSearchKind((input) => (calls++ === 0 ? first(input) : second(input)))]),
    });
    let calls = 0;

    const running = scheduler.start("lead-search");
    const queued = scheduler.start("lead-search");
    expect([running.status, queued.status]).toEqual(["running", "queued"]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(getLatestLeadsRun(db)).toMatchObject({ id: queued.id, status: "queued" });

    finishFirst();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(getRun(db, running.id)?.status).toBe("succeeded");
    expect(getRun(db, queued.id)?.status).toBe("succeeded");
    expect(listLeads(db).map((lead) => lead.company)).toEqual(["Beta", "Acme"]);
  });

  it("is interrupted, with its partial leads kept out, when the app was closed during it", () => {
    const run = createScheduler({ db, checkClaude: claudeCodeFound, kinds: createRunKindRegistry([createLeadSearchKind(() => new Promise(() => {}))]) }).start("lead-search");

    sweepInterruptedRuns(db);

    expect(getRun(db, run.id)).toMatchObject({ status: "interrupted" });
    expect(listLeads(db)).toEqual([]);
  });

  it("does not store leads the agent returns after the run was cancelled", async () => {
    let release!: (output: unknown) => void;
    const scheduler = createScheduler({
      db,
      checkClaude: claudeCodeFound,
      kinds: createRunKindRegistry([createLeadSearchKind(() => new Promise((resolve) => (release = resolve)))]),
    });
    const run = scheduler.start("lead-search");
    await new Promise((resolve) => setTimeout(resolve, 0));

    scheduler.cancel(run.id);
    release([acme]);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(getRun(db, run.id)).toMatchObject({ status: "cancelled", result: null });
    expect(listLeads(db)).toEqual([]);
  });
});

describe("de-duplicating leads across runs", () => {
  it("updates a lead found again at the same posting URL instead of adding it twice", async () => {
    await runLeadsSearch(db, agentReturning([acme]));

    const run = await runLeadsSearch(
      db,
      agentReturning([{ ...acme, postingUrl: "http://www.acme.example/jobs/42/?utm_source=hn#apply", fitScore: 75, salary: null }]),
    );

    expect(leadSearchResult(run)).toMatchObject({ leadsFound: 1, leadsAdded: 0 });
    const [lead] = listLeads(db);
    expect(listLeads(db)).toHaveLength(1);
    expect(lead).toMatchObject({ fitScore: 75, salary: "$90k-$120k", postingUrl: acme.postingUrl, firstRunId: 1, lastRunId: 2 });
  });

  it("refreshes a lead's location, work mode and matched target when a later run finds it again", async () => {
    await runLeadsSearch(db, agentReturning([acme]));
    saveSearchPreferences(db, { ...sampleSearchPreferences, locationTargets: [{ kind: "country", country: "DE", workModes: ["hybrid"] }] });

    await runLeadsSearch(db, agentReturning([{ ...acme, location: "Berlin, Germany", workMode: "hybrid" }]));

    expect(listLeads(db)[0]).toMatchObject({ location: "Berlin, Germany", workMode: "hybrid", matchedTarget: "Hybrid · Germany" });
  });

  it("treats the same company and role at another URL as the same lead", async () => {
    await runLeadsSearch(db, agentReturning([acme]));

    await runLeadsSearch(db, agentReturning([{ ...acme, company: "ACME, Inc.", role: "AI  engineer", postingUrl: "https://boards.example/acme-42" }]));

    expect(listLeads(db)).toHaveLength(1);
  });

  it("keeps posting URLs that differ by a meaningful query parameter apart", async () => {
    await runLeadsSearch(
      db,
      agentReturning([
        { ...acme, role: "AI Engineer", postingUrl: "https://boards.example/acme?gh_jid=1" },
        { ...acme, role: "Data Engineer", postingUrl: "https://boards.example/acme?gh_jid=2" },
      ]),
    );

    expect(listLeads(db)).toHaveLength(2);
  });

  it("collapses duplicates within one run", async () => {
    const run = await runLeadsSearch(db, agentReturning([acme, { ...acme, fitScore: 60 }]));

    expect(leadSearchResult(run)).toMatchObject({ leadsFound: 1, leadsAdded: 1 });
    expect(listLeads(db)).toHaveLength(1);
  });
});

describe("a leads run's progress", () => {
  it("records the agent's events on the run while it searches, and the progress folds from them", async () => {
    let seenMidway: unknown;
    const agent: LeadsAgent = async ({ onEvent }) => {
      onEvent({ type: "plan", steps: ["HN Who is hiring", "Wellfound"] });
      onEvent({ type: "tool-call", id: "1", name: "WebSearch", input: { query: "remote AI engineer" } });
      onEvent({ type: "step-done", step: 0 });
      seenMidway = foldProgress(listRunEvents(db, getLatestLeadsRun(db)!.id));
      return [acme];
    };

    const run = await runLeadsSearch(db, agent);

    expect(seenMidway).toMatchObject({ steps: ["HN Who is hiring", "Wellfound"], done: [0], searches: 1, finishing: false });
    expect(foldProgress(listRunEvents(db, run.id))).toMatchObject({ done: [0], finishing: true });
    expect(listRunEvents(db, run.id).map((event) => (event.type === "status" ? `status:${event.state}` : event.type))).toEqual([
      "status:running",
      "plan",
      "tool-call",
      "step-done",
      "status:finishing",
      "status:succeeded",
    ]);
  });
});

describe("leads grouped by search", () => {
  it("groups leads under the run that first found them, newest run first, best fit first within a run", async () => {
    const first = await runLeadsSearch(db, agentReturning([acme, beta]));
    const gamma = { ...acme, company: "Gamma", postingUrl: "https://gamma.example/jobs/9", fitScore: 50 };
    const second = await runLeadsSearch(db, agentReturning([acme, gamma]));

    const groups = listLeadGroups(db);

    expect(groups.map((group) => [group.run?.id, group.leads.map((lead) => lead.company)])).toEqual([
      [second.id, ["Gamma"]],
      [first.id, ["Beta", "Acme"]],
    ]);
    expect(groups[1].leads[1].lastRunId).toBe(second.id);
  });

  it("can leave out leads with no salary, and the groups they empty, without touching the full list", async () => {
    const gamma = { ...acme, company: "Gamma", postingUrl: "https://gamma.example/jobs/9", salary: undefined };
    await runLeadsSearch(db, agentReturning([acme, beta]));
    const second = await runLeadsSearch(db, agentReturning([gamma]));

    const listed = listLeadGroups(db, { salaryListedOnly: true });

    expect(listed.map((group) => group.leads.map((lead) => lead.company))).toEqual([["Beta", "Acme"]]);
    expect(listLeadGroups(db).map((group) => group.run?.id)).toEqual([second.id, second.id - 1]);
    expect(listLeads(db).map((lead) => lead.company)).toContain("Gamma");
  });

  it("has no groups before any lead is found", () => {
    expect(listLeadGroups(db)).toEqual([]);
  });
});

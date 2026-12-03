import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { setTaskModel } from "@/agent/task-models";
import { createApplication, updateApplication } from "@/applications/applications";
import { createSampleCvVersion } from "@/cv/test-fixtures";
import { createCvVersion, getCvVersion } from "@/cv/versions";
import { checkCv } from "@/ats/check";
import { closePdfRenderer } from "@/cv/render-pdf";
import { openDb, type Db } from "@/db/client";
import { runKinds } from "@/runs/kinds";
import { listRunEvents } from "@/runs/events";
import { createRunKindRegistry } from "@/runs/registry";
import { createScheduler } from "@/runs/scheduler";
import { claudeCodeFound, runToCompletion } from "@/runs/test-support";
import { getLatestAiAtsCheck } from "./ai-ats";
import { AI_ATS_CHECK_KIND, createAiAtsCheckKind, type AiAtsCheckInput } from "./ai-ats-check";
import { aiAtsCheckBlocker, getActiveAiAtsCheckRun, listAiAtsCheckRuns } from "./ai-ats-run";
import type { AiAtsAgent, AiAtsAgentInput } from "./claude-ai-ats-agent";

const valid = {
  score: 82,
  matched: [{ requirement: "TypeScript", evidence: "Built APIs in TypeScript" }],
  missing: [{ requirement: "Terraform", note: "Not in the CV" }],
};
const acme = { company: "Acme", position: "AI Engineer", channel: "Wellfound", appliedOn: "2026-11-30", jobDescription: "We need TypeScript and Terraform." };
const CV_TEXT = "Jane Doe\nSummary\nBuilt APIs in TypeScript";

let db: Db;
let applicationId: number;
beforeEach(() => {
  db = openDb(":memory:");
  createSampleCvVersion(db);
  applicationId = createApplication(db, { ...acme, cvVersionId: 1 }, { draft: true }).id;
});

/** An agent that returns `output` and remembers what it was asked. */
function agentReturning(output: unknown): AiAtsAgent & { calls: AiAtsAgentInput[] } {
  const calls: AiAtsAgentInput[] = [];
  return Object.assign(async (input: AiAtsAgentInput) => (calls.push(input), output), { calls });
}

const input = (overrides: Partial<AiAtsCheckInput> = {}): AiAtsCheckInput => ({ applicationId, cvVersionId: 1, ...overrides });

/** Run an AI ATS check with `agent` to the end, as the app's scheduler does; the CV text is stubbed so no PDF is rendered. */
function runCheck(agent: AiAtsAgent, runInput: unknown = input()) {
  return runToCompletion(db, createAiAtsCheckKind(agent, async () => CV_TEXT), runInput);
}

describe("the AI ATS check run kind", () => {
  it("is a short, Claude Code run of its own kind", () => {
    const kind = createAiAtsCheckKind(agentReturning(valid));

    expect(kind).toMatchObject({ id: "ai-ats-check", label: "AI ATS check", usesClaudeCode: true });
    expect(kind.timeoutMs).toBe(5 * 60 * 1000);
  });

  it("stores the agent's valid check with its score for the version it was started with", async () => {
    const run = await runCheck(agentReturning(valid));

    const stored = getLatestAiAtsCheck(db, applicationId);
    expect(stored).toMatchObject({ applicationId, cvVersionId: 1, ...valid });
    expect(run).toMatchObject({ kind: "ai-ats-check", status: "succeeded", error: null, result: { checkId: stored!.id, score: 82 } });
  });

  it("gives the agent the job description, the CV's extracted text, the model and Claude Code", async () => {
    const agent = agentReturning(valid);

    await runCheck(agent);

    expect(agent.calls[0]).toMatchObject({
      executablePath: "/usr/bin/claude",
      model: "claude-sonnet-5-5",
      jobDescription: acme.jobDescription,
      cvText: CV_TEXT,
    });
  });

  it("uses the model chosen for the AI ATS check task", async () => {
    setTaskModel(db, "ai-ats-check", "claude-haiku-5-5");
    const agent = agentReturning(valid);

    await runCheck(agent);

    expect(agent.calls[0].model).toBe("claude-haiku-5-5");
  });

  it("judges the version the run was started with, even when the application has moved on", async () => {
    const other = createCvVersion(db, { name: "Other", cv: getCvVersion(db, 1)!.cv });
    updateApplication(db, applicationId, { ...acme, cvVersionId: other.id });

    await runCheck(agentReturning(valid), input({ cvVersionId: 1 }));

    expect(getLatestAiAtsCheck(db, applicationId)?.cvVersionId).toBe(1);
  });

  it("records the agent's events with the run", async () => {
    const agent: AiAtsAgent = async ({ onEvent }) => (onEvent({ type: "text", text: "Reading the CV" }), valid);

    const run = await runCheck(agent);

    expect(listRunEvents(db, run.id)).toContainEqual(expect.objectContaining({ type: "text", text: "Reading the CV" }));
  });

  it.each([
    ["has no score", { matched: valid.matched, missing: valid.missing }, /score: /],
    ["has a score above 100", { ...valid, score: 150 }, /score: /],
    ["has a fractional score", { ...valid, score: 80.5 }, /score: /],
    ["has a match without evidence", { ...valid, matched: [{ requirement: "TypeScript" }] }, /matched\.0\.evidence: /],
    ["is not an object", "Sorry, I could not do that.", /\(answer\)/],
    ["is empty", null, /\(answer\)/],
  ])("fails the run with the validation issues, storing nothing, when the output %s", async (_name, output, issue) => {
    const run = await runCheck(agentReturning(output));

    expect(run.status).toBe("failed");
    expect(run.error).toContain("not a valid AI ATS check");
    expect(run.error).toMatch(issue);
    expect(getLatestAiAtsCheck(db, applicationId)).toBeUndefined();
  });

  it("fails with the agent's message when the agent fails, storing nothing", async () => {
    const run = await runCheck(async () => {
      throw new Error("The AI ATS agent stopped (error_max_turns)");
    });

    expect(run).toMatchObject({ status: "failed", error: "The AI ATS agent stopped (error_max_turns)" });
    expect(getLatestAiAtsCheck(db, applicationId)).toBeUndefined();
  });

  it("fails without asking the agent when the application has no job description", async () => {
    updateApplication(db, applicationId, { ...acme, jobDescription: "  ", cvVersionId: 1 });
    const agent = agentReturning(valid);

    const run = await runCheck(agent);

    expect(run).toMatchObject({ status: "failed", error: "The application has no job description to check the CV against." });
    expect(agent.calls).toHaveLength(0);
  });

  it("fails clearly when the application or version is gone, or the input is not one", async () => {
    const agent = agentReturning(valid);

    expect(await runCheck(agent, input({ applicationId: 99 }))).toMatchObject({ status: "failed", error: "Application 99 no longer exists." });
    expect(await runCheck(agent, input({ cvVersionId: 99 }))).toMatchObject({ status: "failed", error: "CV version 99 no longer exists." });
    expect(await runCheck(agent, null)).toMatchObject({ status: "failed", error: expect.stringContaining("without an application") });
    expect(agent.calls).toHaveLength(0);
  });

  it("does not store a check the agent returns after the run was cancelled", async () => {
    let release!: (output: unknown) => void;
    const scheduler = createScheduler({
      db,
      checkClaude: claudeCodeFound,
      kinds: createRunKindRegistry([createAiAtsCheckKind(() => new Promise((resolve) => (release = resolve)), async () => CV_TEXT)]),
    });
    const run = scheduler.start(AI_ATS_CHECK_KIND, input());
    await new Promise((resolve) => setTimeout(resolve, 0));

    scheduler.cancel(run.id);
    release(valid);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(getLatestAiAtsCheck(db, applicationId)).toBeUndefined();
  });
});

describe("the CV text the agent reads", () => {
  afterAll(closePdfRenderer);

  it("is the text extracted from the version's PDF, the same text the structure checks read", async () => {
    const agent = agentReturning(valid);

    await runToCompletion(db, createAiAtsCheckKind(agent), input());

    const { text } = await checkCv(getCvVersion(db, 1)!.cv, 1);
    expect(agent.calls[0].cvText).toBe(text);
    expect(agent.calls[0].cvText).toContain("Jane Doe");
  }, 30_000);
});

describe("the run kind registry", () => {
  it("lists the AI ATS check beside lead search and tailoring", () => {
    expect(runKinds.list().map((kind) => kind.id)).toEqual(["lead-search", "ai-ats-check", "tailor-cv", "cover-letter", "setup-extraction"]);
    expect(runKinds.require(AI_ATS_CHECK_KIND).usesClaudeCode).toBe(true);
  });
});

describe("the AI ATS check of an application, as the page needs it", () => {
  it("is blocked without a CV version or a job description, in that order", () => {
    expect(aiAtsCheckBlocker({ cvVersionId: 1, jobDescription: "JD" })).toBeNull();
    expect(aiAtsCheckBlocker({ cvVersionId: null, jobDescription: "JD" })).toBe("no-cv-version");
    expect(aiAtsCheckBlocker({ cvVersionId: 1, jobDescription: "   " })).toBe("no-job-description");
    expect(aiAtsCheckBlocker({ cvVersionId: null, jobDescription: "" })).toBe("no-cv-version");
  });

  it("finds the application's queued, running or waiting check run, and no other application's", () => {
    const other = createApplication(db, { ...acme, cvVersionId: 1 }, { draft: true }).id;
    const scheduler = createScheduler({
      db,
      checkClaude: claudeCodeFound,
      kinds: createRunKindRegistry([createAiAtsCheckKind(() => new Promise(() => {}), async () => CV_TEXT)]),
    });
    expect(getActiveAiAtsCheckRun(db, applicationId)).toBeUndefined();

    const running = scheduler.start(AI_ATS_CHECK_KIND, input());
    const queued = scheduler.start(AI_ATS_CHECK_KIND, input({ applicationId: other }));

    expect(running.status).toBe("running");
    expect(queued.status).toBe("queued");
    expect(getActiveAiAtsCheckRun(db, applicationId)?.id).toBe(running.id);
    expect(getActiveAiAtsCheckRun(db, other)?.id).toBe(queued.id);
    expect(listAiAtsCheckRuns(db, applicationId).map((run) => run.id)).toEqual([running.id]);
  });

  it("no longer finds a run once it finished, but lists it, newest first", async () => {
    const first = await runCheck(agentReturning("nope"));
    const second = await runCheck(agentReturning(valid));

    expect(getActiveAiAtsCheckRun(db, applicationId)).toBeUndefined();
    expect(listAiAtsCheckRuns(db, applicationId).map((run) => [run.id, run.status])).toEqual([
      [second.id, "succeeded"],
      [first.id, "failed"],
    ]);
  });
});

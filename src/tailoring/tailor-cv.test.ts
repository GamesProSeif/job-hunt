import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { setTaskModel } from "@/agent/task-models";
import { createApplication, getApplication, linkCvVersion } from "@/applications/applications";
import { closePdfRenderer } from "@/cv/render-pdf";
import { setMasterProfile } from "@/cv/master-profile";
import type { CvInput } from "@/cv/schema";
import { createSampleCvVersion, sampleCv, twoPageCv } from "@/cv/test-fixtures";
import { getCvVersion, listCvVersions } from "@/cv/versions";
import { openDb, type Db } from "@/db/client";
import { setPageLimit } from "@/settings/page-limit";
import { listRunEvents } from "@/runs/events";
import { createRunKindRegistry } from "@/runs/registry";
import { createScheduler } from "@/runs/scheduler";
import { getRun } from "@/runs/store";
import { claudeCodeFound, runToCompletion } from "@/runs/test-support";
import { isFinalStatus } from "@/runs/types";
import type { StartAiAtsCheckResult } from "./ai-ats-run";
import type { TailorCvAgent, TailorCvAgentInput, TailorCvTools } from "./claude-tailor-cv-agent";
import { createTailorCvKind, TAILOR_CV_KIND, type TailorCvResult } from "./tailor-cv";
import { getActiveTailorCvRun, listTailorCvRuns, TAILOR_CV_BLOCKER_MESSAGES, tailorCvBlocker } from "./tailor-cv-run";
import { runKinds } from "@/runs/kinds";

const JD = "We are hiring an AI Engineer to build LLM features in TypeScript and Python.";
const acme = { company: "Acme", position: "AI Engineer", channel: "Wellfound", appliedOn: "2026-11-30", jobDescription: JD };

let db: Db;
let applicationId: number;
beforeEach(() => {
  db = openDb(":memory:");
  createSampleCvVersion(db);
  setMasterProfile(db, sampleCv);
  applicationId = createApplication(db, acme, { draft: true }).id;
});
afterAll(closePdfRenderer);

/** A draft made only of the master profile's facts: select, reorder, rephrase. */
function validDraft(): CvInput {
  const draft = structuredClone(sampleCv);
  draft.header.title = "AI Engineer";
  return draft;
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
async function until(condition: () => boolean) {
  for (let i = 0; i < 2000 && !condition(); i++) await new Promise((resolve) => setTimeout(resolve, 5));
  if (!condition()) throw new Error("timed out waiting");
}

const aiAtsStarted = (runId = 99): StartAiAtsCheckResult => ({ status: "started", run: { id: runId } as never });

/** An agent running `script` with the tools it is given, remembering what it was asked. */
function agentRunning(script: (tools: TailorCvTools, input: TailorCvAgentInput) => Promise<unknown>) {
  const calls: TailorCvAgentInput[] = [];
  const agent: TailorCvAgent = async (input) => {
    calls.push(input);
    await script(input.tools, input);
  };
  return Object.assign(agent, { calls });
}

function kindOf(agent: TailorCvAgent, startAiAts: (applicationId: number) => Promise<StartAiAtsCheckResult> = async () => aiAtsStarted()) {
  return createTailorCvKind(agent, startAiAts);
}

const run = (agent: TailorCvAgent, startAiAts?: (applicationId: number) => Promise<StartAiAtsCheckResult>, input: unknown = { applicationId }) =>
  runToCompletion(db, kindOf(agent, startAiAts), input);

describe("the tailor-cv run kind", () => {
  it("is a 15 minute Claude Code run of its own kind", () => {
    const kind = kindOf(agentRunning(async () => {}));
    expect(kind).toMatchObject({ id: "tailor-cv", label: "Tailoring run", usesClaudeCode: true, timeoutMs: 15 * 60 * 1000 });
  });

  it("gives the agent the tailoring task's model and Claude Code, and the context through its tools", async () => {
    setTaskModel(db, "tailoring", "claude-sonnet-5-5");
    const agent = agentRunning(async () => {});
    await run(agent);
    expect(agent.calls[0]).toMatchObject({ executablePath: "/usr/bin/claude", model: "claude-sonnet-5-5" });

    setTaskModel(db, "tailoring", "claude-opus-5-5");
    const context = agentRunning(async (tools) => {
      expect(tools.readContext()).toMatchObject({
        application: { id: applicationId, company: "Acme", position: "AI Engineer", jobDescription: JD },
        masterProfile: expect.objectContaining({ header: expect.objectContaining({ name: "Jane Doe" }) }),
        compareWith: { id: 1, name: "Sample CV" },
        pageLimit: 1,
      });
    });
    expect((await run(context)).status).toBe("failed"); // it never saved; the assertions above ran
    expect(context.calls[0].model).toBe("claude-opus-5-5");
  });

  it("saves a valid draft as a version made from the master profile, linked to the application, and starts an AI ATS check", async () => {
    const started: number[] = [];
    const finished = await run(
      agentRunning(async (tools) => {
        const saved = await tools.saveDraft(validDraft());
        expect(saved.ok).toBe(true);
      }),
      async (id) => (started.push(id), aiAtsStarted(42)),
    );

    const version = listCvVersions(db).at(-1)!;
    expect(version).toMatchObject({ id: 2, name: "Acme - AI Engineer", fromMasterProfile: true });
    expect(getApplication(db, applicationId)!.cvVersionId).toBe(2);
    expect(started).toEqual([applicationId]);
    expect(finished).toMatchObject({
      status: "succeeded",
      result: { versionId: 2, replacedVersionId: null, aiAtsCheck: { status: "started", runId: 42 } } satisfies TailorCvResult,
    });
  });

  it("records the version the application had, locked or not, as the one replaced", async () => {
    linkCvVersion(db, applicationId, 1);
    const finished = await run(agentRunning(async (tools) => void (await tools.saveDraft(validDraft()))));
    expect(finished.result).toMatchObject({ versionId: 2, replacedVersionId: 1 });
  });

  it("still succeeds when the AI ATS check cannot start, saying why", async () => {
    const claudeCodeStopped: StartAiAtsCheckResult = { status: "claude-code", error: { kind: "missing", message: "Claude Code is not installed." } as never };
    const finished = await run(agentRunning(async (tools) => void (await tools.saveDraft(validDraft()))), async () => claudeCodeStopped);
    expect(finished).toMatchObject({
      status: "succeeded",
      result: { versionId: 2, aiAtsCheck: { status: "not-started", reason: "Claude Code is not installed." } },
    });

    const blocked = await run(agentRunning(async (tools) => void (await tools.saveDraft(validDraft()))), async () => ({ status: "blocked", reason: "no-job-description" }));
    expect(blocked.result).toMatchObject({ aiAtsCheck: { status: "not-started", reason: expect.stringContaining("job description") } });

    const threw = await run(agentRunning(async (tools) => void (await tools.saveDraft(validDraft()))), async () => {
      throw new Error("db locked");
    });
    expect(threw).toMatchObject({ status: "succeeded", result: { aiAtsCheck: { status: "not-started", reason: "db locked" } } });
  });

  it("never fails after a version is saved, even when the agent then breaks", async () => {
    const finished = await run(
      agentRunning(async (tools) => {
        await tools.saveDraft(validDraft());
        throw new Error("The tailoring agent stopped (error_max_turns)");
      }),
    );
    expect(finished).toMatchObject({ status: "succeeded", result: { versionId: 2 } });
  });

  it("fails, saving nothing, when the agent ends without saving or breaks first", async () => {
    const quiet = await run(agentRunning(async () => {}));
    expect(quiet).toMatchObject({ status: "failed", error: expect.stringContaining("without saving") });

    const broken = await run(
      agentRunning(async () => {
        throw new Error("The tailoring agent stopped (error_max_turns)");
      }),
    );
    expect(broken).toMatchObject({ status: "failed", error: "The tailoring agent stopped (error_max_turns)" });
    expect(listCvVersions(db)).toHaveLength(1);
  });

  it("fails clearly, without asking the agent, when the application, job description or master profile is missing", async () => {
    const agent = agentRunning(async () => {});
    expect(await run(agent, undefined, { applicationId: 999 })).toMatchObject({ status: "failed", error: expect.stringContaining("no longer exists") });
    expect(await run(agent, undefined, {})).toMatchObject({ status: "failed", error: expect.stringContaining("without an application") });

    const bare = createApplication(db, { ...acme, jobDescription: "" }, { draft: true }).id;
    expect(await run(agent, undefined, { applicationId: bare })).toMatchObject({ status: "failed", error: expect.stringContaining("no job description") });

    const noProfileDb = openDb(":memory:");
    const other = createApplication(noProfileDb, acme, { draft: true }).id;
    expect(await runToCompletion(noProfileDb, kindOf(agent), { applicationId: other })).toMatchObject({ status: "failed", error: expect.stringContaining("master profile") });
    expect(agent.calls).toHaveLength(0);
  });

  it("records the agent's events with the run", async () => {
    const finished = await run(agentRunning(async (_tools, { onEvent }) => onEvent({ type: "text", text: "Reading the job" })));
    expect(listRunEvents(db, finished.id)).toContainEqual(expect.objectContaining({ type: "text", text: "Reading the job" }));
  });
});

describe("checking a draft", () => {
  it("reports the structure checks and page count against the comparison version, saving nothing", async () => {
    let report: unknown;
    await run(
      agentRunning(async (tools) => {
        const checked = await tools.checkDraft(validDraft());
        report = checked.ok && checked.report;
      }),
    );
    expect(report).toMatchObject({ before: { versionId: 1, pageCount: 1 }, after: { versionId: null, passed: true, pageCount: 1, pageLimit: 1 } });
    expect(listCvVersions(db)).toHaveLength(1);
  });

  it("lists the problems of an invalid draft", async () => {
    let result: unknown;
    await run(agentRunning(async (tools) => void (result = await tools.checkDraft({ header: { name: "Jane" }, sections: [] }))));
    expect(result).toMatchObject({ ok: false, problems: expect.arrayContaining([expect.stringContaining("header.email")]) });
  });
});

describe("saving a draft", () => {
  it("rejects an invalid draft with its problems, and saves the draft once fixed", async () => {
    const results: { ok: boolean; problems?: string[] }[] = [];
    const finished = await run(
      agentRunning(async (tools) => {
        results.push(await tools.saveDraft({ header: { name: "Jane" }, sections: [] }));
        results.push(await tools.saveDraft(validDraft()));
      }),
    );
    expect(results[0]).toMatchObject({ ok: false, problems: expect.arrayContaining([expect.stringContaining("header.email")]) });
    expect(results[1].ok).toBe(true);
    expect(finished.status).toBe("succeeded");
    expect(listCvVersions(db)).toHaveLength(2);
  });

  it("rejects a draft over the page limit, then saves it trimmed", async () => {
    setMasterProfile(db, twoPageCv);
    const results: { ok: boolean; problems?: string[] }[] = [];
    await run(
      agentRunning(async (tools) => {
        results.push(await tools.saveDraft(twoPageCv));
        results.push(await tools.saveDraft(validDraft()));
      }),
    );
    expect(results[0]).toMatchObject({ ok: false, problems: [expect.stringMatching(/page/i)] });
    expect(results[1].ok).toBe(true);
  });

  it("accepts a two page draft when the page limit is two", async () => {
    setMasterProfile(db, twoPageCv);
    setPageLimit(db, 2);
    let result: { ok: boolean } | undefined;
    await run(agentRunning(async (tools) => void (result = await tools.saveDraft(twoPageCv))));
    expect(result?.ok).toBe(true);
  });

  it("rejects a draft stating a fact the master profile does not have, listing each item", async () => {
    const draft = validDraft();
    draft.header.phone = "+1 555 010 0000";
    const experience = draft.sections.find((s) => s.kind === "experience")! as Extract<CvInput["sections"][number], { kind: "experience" }>;
    experience.entries[0].organisation = "Hooli";

    let result: { ok: boolean; problems?: string[] } | undefined;
    const finished = await run(agentRunning(async (tools) => void (result = await tools.saveDraft(draft))));

    expect(result).toMatchObject({ ok: false, problems: [expect.stringContaining("+1 555 010 0000"), expect.stringContaining("Hooli")] });
    expect(finished.status).toBe("failed");
    expect(listCvVersions(db)).toHaveLength(1);
  });

  it("accepts a fact the user gave in an answer to this run's questions", async () => {
    const draft = validDraft();
    const experience = draft.sections.find((s) => s.kind === "experience")! as Extract<CvInput["sections"][number], { kind: "experience" }>;
    experience.entries[0].organisation = "Hooli";

    const scheduler = createScheduler({ db, kinds: createRunKindRegistry([kindOf(agentRunning(async (tools) => {
      await tools.ask([{ id: "docker", text: "Have you used Docker?" }]);
      expect((await tools.saveDraft(draft)).ok).toBe(true);
    }))]), checkClaude: claudeCodeFound });
    const started = scheduler.start("tailor-cv", { applicationId });
    await until(() => getRun(db, started.id)!.status === "waiting");
    scheduler.answer(started.id, { q1: "Yes, at Hooli, in 2023." });
    await until(() => isFinalStatus(getRun(db, started.id)!.status));

    expect(getRun(db, started.id)!.status).toBe("succeeded");
  });

  it("saves only once: a second save is refused", async () => {
    let second: { ok: boolean } | undefined;
    await run(
      agentRunning(async (tools) => {
        await tools.saveDraft(validDraft());
        second = await tools.saveDraft(validDraft());
      }),
    );
    expect(second).toMatchObject({ ok: false });
    expect(listCvVersions(db)).toHaveLength(2);
  });

  it("saves nothing once the run is cancelled", async () => {
    const scheduler = createScheduler({ db, kinds: createRunKindRegistry([kindOf(agentRunning(async (tools, { signal }) => {
      await new Promise((resolve) => signal?.addEventListener("abort", resolve));
      await expect(tools.saveDraft(validDraft())).rejects.toThrow(/stopped/);
    }))]), checkClaude: claudeCodeFound });
    const started = scheduler.start("tailor-cv", { applicationId });
    await flush();
    scheduler.cancel(started.id);
    await flush();
    await flush();

    expect(getRun(db, started.id)!.status).toBe("cancelled");
    expect(listCvVersions(db)).toHaveLength(1);
    expect(getApplication(db, applicationId)!.cvVersionId).toBeNull();
  });
});

describe("asking questions", () => {
  it("asks a batch before the first draft and gives the agent the answers", async () => {
    let answers: unknown;
    const scheduler = createScheduler({ db, kinds: createRunKindRegistry([kindOf(agentRunning(async (tools) => {
      answers = await tools.ask([{ id: "k8s", text: "Have you used Kubernetes?" }, { id: "py", text: "Python?" }]);
      await tools.saveDraft(validDraft());
    }))]), checkClaude: claudeCodeFound });
    const started = scheduler.start("tailor-cv", { applicationId });
    await until(() => getRun(db, started.id)!.status === "waiting");
    scheduler.answer(started.id, { q1: "At Initech", q2: "" });
    await until(() => isFinalStatus(getRun(db, started.id)!.status));

    expect(answers).toEqual({ answers: [{ id: "k8s", text: "At Initech" }], skipped: ["py"] });
  });

  it("refuses ask_user after the first draft check, telling the agent to continue", async () => {
    let refusal: unknown;
    await run(
      agentRunning(async (tools) => {
        await tools.checkDraft(validDraft());
        refusal = await tools.ask([{ id: "late", text: "One more thing?" }]).catch((error: Error) => error.message);
      }),
    );
    expect(refusal).toMatch(/continue with what you have/i);
  });

  it("refuses ask_user after a save, and after a rejected save", async () => {
    const refusals: unknown[] = [];
    await run(
      agentRunning(async (tools) => {
        await tools.saveDraft({ header: {}, sections: [] });
        refusals.push(await tools.ask([{ id: "a", text: "More?" }]).catch((error: Error) => error.message));
        await tools.saveDraft(validDraft());
        refusals.push(await tools.ask([{ id: "b", text: "Again?" }]).catch((error: Error) => error.message));
      }),
    );
    expect(refusals).toEqual([expect.stringMatching(/continue/i), expect.stringMatching(/continue/i)]);
  });

  it("puts earlier answers in the restarted run's input, and grounds drafts in them", async () => {
    const draft = validDraft();
    const experience = draft.sections.find((s) => s.kind === "experience")! as Extract<CvInput["sections"][number], { kind: "experience" }>;
    experience.entries[0].organisation = "Hooli";
    const kinds = createRunKindRegistry([kindOf(agentRunning(async (tools, { priorAnswers }) => {
      if (priorAnswers.length === 0) {
        await tools.ask([{ id: "docker", text: "Have you used Docker?" }]);
        await new Promise(() => {}); // hangs until the app closes
      }
      expect((await tools.saveDraft(draft)).ok).toBe(true);
    }))]);
    const first = createScheduler({ db, kinds, checkClaude: claudeCodeFound });
    const started = first.start("tailor-cv", { applicationId });
    await until(() => getRun(db, started.id)!.status === "waiting");
    first.answer(started.id, { q1: "Yes, at Hooli." });
    await flush();
    const { sweepInterruptedRuns } = await import("@/runs/store");
    sweepInterruptedRuns(db);

    const second = createScheduler({ db, kinds, checkClaude: claudeCodeFound });
    const restarted = second.restart(started.id);
    await until(() => isFinalStatus(getRun(db, restarted.id)!.status));

    expect(getRun(db, restarted.id)!.status).toBe("succeeded");
    expect(getCvVersion(db, 2)).toBeDefined();
  });
});

describe("the run kind registry", () => {
  it("lists the tailoring run, which uses Claude Code", () => {
    expect(runKinds.require(TAILOR_CV_KIND)).toMatchObject({ label: "Tailoring run", usesClaudeCode: true });
  });
});

describe("the tailoring run of an application, as the page needs it", () => {
  it("is blocked without a job description or a master profile, in that order", () => {
    expect(tailorCvBlocker({ jobDescription: "JD" }, { hasMasterProfile: true })).toBeNull();
    expect(tailorCvBlocker({ jobDescription: "  " }, { hasMasterProfile: true })).toBe("no-job-description");
    expect(tailorCvBlocker({ jobDescription: "JD" }, { hasMasterProfile: false })).toBe("no-master-profile");
    expect(tailorCvBlocker({ jobDescription: "" }, { hasMasterProfile: false })).toBe("no-job-description");
    expect(Object.values(TAILOR_CV_BLOCKER_MESSAGES).every((message) => message.length > 0)).toBe(true);
  });

  it("finds the application's queued, running or waiting run, and no other application's", () => {
    const other = createApplication(db, acme, { draft: true }).id;
    const scheduler = createScheduler({ db, checkClaude: claudeCodeFound, kinds: createRunKindRegistry([kindOf(agentRunning(() => new Promise(() => {})))]) });
    expect(getActiveTailorCvRun(db, applicationId)).toBeUndefined();

    const running = scheduler.start(TAILOR_CV_KIND, { applicationId });
    const queued = scheduler.start(TAILOR_CV_KIND, { applicationId: other });

    expect([running.status, queued.status]).toEqual(["running", "queued"]);
    expect(getActiveTailorCvRun(db, applicationId)?.id).toBe(running.id);
    expect(getActiveTailorCvRun(db, other)?.id).toBe(queued.id);
    expect(listTailorCvRuns(db, applicationId).map((r) => r.id)).toEqual([running.id]);
  });

  it("lists finished runs newest first and no longer finds them as active", async () => {
    const first = await run(agentRunning(async () => {}));
    const second = await run(agentRunning(async (tools) => void (await tools.saveDraft(validDraft()))));

    expect(getActiveTailorCvRun(db, applicationId)).toBeUndefined();
    expect(listTailorCvRuns(db, applicationId).map((r) => [r.id, r.status])).toEqual([
      [second.id, "succeeded"],
      [first.id, "failed"],
    ]);
  });
});

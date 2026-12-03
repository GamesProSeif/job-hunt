import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { setTaskModel } from "@/agent/task-models";
import { getMasterProfile, setMasterProfile } from "@/cv/master-profile";
import { closePdfRenderer, renderPdf } from "@/cv/render-pdf";
import { parseCv, type CvInput } from "@/cv/schema";
import { sampleCv } from "@/cv/test-fixtures";
import { openDb, type Db } from "@/db/client";
import { runKinds } from "@/runs/kinds";
import { listRunEvents } from "@/runs/events";
import { createRunKindRegistry } from "@/runs/registry";
import { createScheduler } from "@/runs/scheduler";
import { getRun, sweepInterruptedRuns } from "@/runs/store";
import { claudeCodeFound, runToCompletion } from "@/runs/test-support";
import { isFinalStatus } from "@/runs/types";
import type { SetupExtractionAgent, SetupExtractionAgentInput, SetupExtractionTools } from "./claude-setup-extraction-agent";
import { readCvText } from "./read-cv-text";
import { createSetupExtractionKind, SETUP_EXTRACTION_KIND } from "./setup-extraction";
import { docxBytes } from "./test-fixtures";

let db: Db;
beforeEach(() => {
  db = openDb(":memory:");
});
afterAll(closePdfRenderer);

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
async function until(condition: () => boolean) {
  for (let i = 0; i < 2000 && !condition(); i++) await new Promise((resolve) => setTimeout(resolve, 5));
  if (!condition()) throw new Error("timed out waiting");
}

/** An agent running `script` with the tools it is given, remembering what it was asked. */
function agentRunning(script: (tools: SetupExtractionTools, input: SetupExtractionAgentInput) => Promise<unknown>) {
  const calls: SetupExtractionAgentInput[] = [];
  const agent: SetupExtractionAgent = async (input) => {
    calls.push(input);
    await script(input.tools, input);
  };
  return Object.assign(agent, { calls });
}

const kindOf = (agent: SetupExtractionAgent) => createSetupExtractionKind(agent);
const run = (agent: SetupExtractionAgent, input: unknown = { text: "Jane Doe, engineer" }) => runToCompletion(db, kindOf(agent), input);
const schedulerFor = (agent: SetupExtractionAgent) => createScheduler({ db, kinds: createRunKindRegistry([kindOf(agent)]), checkClaude: claudeCodeFound });

const clone = (): CvInput => structuredClone(sampleCv);
const experienceOf = (cv: CvInput) => {
  const section = cv.sections.find((s) => s.kind === "experience");
  if (section?.kind !== "experience") throw new Error("no experience");
  return section;
};

describe("the setup-extraction run kind", () => {
  it("is a Claude Code run of its own kind", () => {
    expect(kindOf(agentRunning(async () => {}))).toMatchObject({ id: "setup-extraction", label: "Setup extraction run", usesClaudeCode: true });
    expect(runKinds.require(SETUP_EXTRACTION_KIND)).toMatchObject({ usesClaudeCode: true });
  });

  it("gives the agent the text, no master profile on a first run, the task's model and Claude Code", async () => {
    setTaskModel(db, "setup-extraction", "claude-sonnet-5-5");
    const agent = agentRunning(async () => {});

    await run(agent, { text: "Jane Doe, engineer" });

    expect(agent.calls[0]).toMatchObject({ text: "Jane Doe, engineer", masterProfile: null, model: "claude-sonnet-5-5", executablePath: "/usr/bin/claude" });
  });

  it("gives the agent the current master profile to merge into", async () => {
    setMasterProfile(db, sampleCv);
    const agent = agentRunning(async () => {});

    await run(agent);

    expect(agent.calls[0].masterProfile).toMatchObject({ header: { name: "Jane Doe" } });
  });

  it("saves a master profile that passes the CV schema, once", async () => {
    let second: { ok: boolean } | undefined;
    const finished = await run(
      agentRunning(async (tools) => {
        expect((await tools.saveProfile(clone())).ok).toBe(true);
        second = await tools.saveProfile(clone());
      }),
    );

    expect(finished).toMatchObject({ status: "succeeded", result: { replacedExisting: false } });
    expect(parseCv(getMasterProfile(db)).success).toBe(true);
    expect(second).toMatchObject({ ok: false });
  });

  it("rejects an invalid profile with its problems and saves nothing", async () => {
    let result: { ok: boolean; problems?: string[] } | undefined;
    const finished = await run(agentRunning(async (tools) => void (result = await tools.saveProfile({ header: { name: "Jane" }, sections: [] }))));

    expect(result).toMatchObject({ ok: false, problems: expect.arrayContaining([expect.stringContaining("header.email")]) });
    expect(finished.status).toBe("failed");
    expect(getMasterProfile(db)).toBeUndefined();
  });

  it("checks a profile without saving it", async () => {
    let result: { ok: boolean } | undefined;
    await run(agentRunning(async (tools) => void (result = await tools.checkProfile(clone()))));

    expect(result?.ok).toBe(true);
    expect(getMasterProfile(db)).toBeUndefined();
  });

  it("fails, leaving the master profile as it was, when the agent ends without saving or breaks first", async () => {
    setMasterProfile(db, sampleCv);
    const before = getMasterProfile(db);

    const quiet = await run(agentRunning(async () => {}));
    const broken = await run(
      agentRunning(async () => {
        throw new Error("The setup extraction agent stopped (error_max_turns)");
      }),
    );

    expect(quiet).toMatchObject({ status: "failed", error: expect.stringContaining("without saving") });
    expect(broken).toMatchObject({ status: "failed", error: "The setup extraction agent stopped (error_max_turns)" });
    expect(getMasterProfile(db)).toEqual(before);
  });

  it("never fails after the profile is saved, even when the agent then breaks", async () => {
    const finished = await run(
      agentRunning(async (tools) => {
        await tools.saveProfile(clone());
        throw new Error("boom");
      }),
    );
    expect(finished.status).toBe("succeeded");
  });

  it("fails clearly, without asking the agent, when started without text", async () => {
    const agent = agentRunning(async () => {});

    expect(await run(agent, {})).toMatchObject({ status: "failed", error: expect.stringContaining("without text") });
    expect(await run(agent, { text: "   " })).toMatchObject({ status: "failed", error: expect.stringContaining("without text") });
    expect(agent.calls).toHaveLength(0);
  });

  it("records the agent's events with the run", async () => {
    const finished = await run(agentRunning(async (_tools, { onEvent }) => onEvent({ type: "text", text: "Reading the CV" })));

    expect(listRunEvents(db, finished.id)).toContainEqual(expect.objectContaining({ type: "text", text: "Reading the CV" }));
  });
});

describe("merging into an existing master profile", () => {
  beforeEach(() => void setMasterProfile(db, sampleCv));

  it("adds and updates, keeping everything else", async () => {
    const merged = clone();
    merged.header.title = "Staff Engineer";
    experienceOf(merged).entries[0].bullets?.push("Cut deploy time in half");
    experienceOf(merged).entries.push({ organisation: "Hooli", title: "Engineer", bullets: [] });

    const finished = await run(agentRunning(async (tools) => void (await tools.saveProfile(merged))));

    expect(finished).toMatchObject({ status: "succeeded", result: { replacedExisting: true } });
    const saved = getMasterProfile(db)!;
    expect(saved.header.title).toBe("Staff Engineer");
    expect(experienceOf(saved as CvInput).entries.map((e) => e.organisation)).toContain("Hooli");
  });

  it("never removes an entry: a profile that drops one is rejected, naming it, and the profile is unchanged", async () => {
    const before = getMasterProfile(db);
    const dropping = clone();
    const [dropped] = experienceOf(dropping).entries.splice(0, 1);
    const results: { ok: boolean; problems?: string[] }[] = [];

    const finished = await run(
      agentRunning(async (tools) => {
        results.push(await tools.checkProfile(dropping));
        results.push(await tools.saveProfile(dropping));
      }),
    );

    expect(results[0]).toMatchObject({ ok: false, problems: [expect.stringContaining(dropped.organisation)] });
    expect(results[1]).toMatchObject({ ok: false, problems: [expect.stringContaining(dropped.organisation)] });
    expect(finished.status).toBe("failed");
    expect(getMasterProfile(db)).toEqual(before);
  });

  it("accepts the full profile once the agent restores what it dropped", async () => {
    const dropping = clone();
    experienceOf(dropping).entries.splice(0, 1);
    let saved: { ok: boolean } | undefined;

    const finished = await run(
      agentRunning(async (tools) => {
        await tools.saveProfile(dropping);
        saved = await tools.saveProfile(clone());
      }),
    );

    expect(saved?.ok).toBe(true);
    expect(finished.status).toBe("succeeded");
  });
});

describe("asking the gap questions", () => {
  it("asks one batch and gives the agent the answers", async () => {
    let answers: unknown;
    const scheduler = schedulerFor(
      agentRunning(async (tools) => {
        answers = await tools.ask([{ id: "dates", text: "When did you leave Initech?" }, { id: "tools", text: "Which databases?" }]);
        await tools.saveProfile(clone());
      }),
    );
    const started = scheduler.start(SETUP_EXTRACTION_KIND, { text: "Jane" });
    await until(() => getRun(db, started.id)!.status === "waiting");
    scheduler.answer(started.id, { q1: "September 2025", q2: "" });
    await until(() => isFinalStatus(getRun(db, started.id)!.status));

    expect(answers).toEqual({ answers: [{ id: "dates", text: "September 2025" }], skipped: ["tools"] });
  });

  it("refuses a second ask_user call, telling the agent to continue", async () => {
    let refusal: unknown;
    const scheduler = schedulerFor(
      agentRunning(async (tools) => {
        await tools.ask([{ id: "a", text: "First?" }]);
        refusal = await tools.ask([{ id: "b", text: "Second?" }]).catch((error: Error) => error.message);
        await tools.saveProfile(clone());
      }),
    );
    const started = scheduler.start(SETUP_EXTRACTION_KIND, { text: "Jane" });
    await until(() => getRun(db, started.id)!.status === "waiting");
    scheduler.answer(started.id, { q1: "x" });
    await until(() => isFinalStatus(getRun(db, started.id)!.status));

    expect(refusal).toMatch(/one ask_user call/i);
    expect(refusal).toMatch(/continue/i);
  });

  it("refuses ask_user after a save", async () => {
    let refusal: unknown;
    await run(
      agentRunning(async (tools) => {
        await tools.saveProfile(clone());
        refusal = await tools.ask([{ id: "late", text: "More?" }]).catch((error: Error) => error.message);
      }),
    );
    expect(refusal).toMatch(/continue/i);
  });

  it("puts earlier answers in the restarted run's input and does not ask them again", async () => {
    const kinds = createRunKindRegistry([
      kindOf(
        agentRunning(async (tools, { priorAnswers }) => {
          if (priorAnswers.length === 0) {
            await tools.ask([{ id: "dates", text: "When did you leave Initech?" }]);
            await new Promise(() => {}); // hangs until the app closes
          }
          expect(priorAnswers).toEqual([{ text: "When did you leave Initech?", answer: "September 2025" }]);
          await tools.saveProfile(clone());
        }),
      ),
    ]);
    const first = createScheduler({ db, kinds, checkClaude: claudeCodeFound });
    const started = first.start(SETUP_EXTRACTION_KIND, { text: "Jane" });
    await until(() => getRun(db, started.id)!.status === "waiting");
    first.answer(started.id, { q1: "September 2025" });
    await flush();
    sweepInterruptedRuns(db);

    const restarted = createScheduler({ db, kinds, checkClaude: claudeCodeFound }).restart(started.id);
    await until(() => isFinalStatus(getRun(db, restarted.id)!.status));

    expect(getRun(db, restarted.id)!.status).toBe("succeeded");
  });
});

describe("a run that does not finish leaves the master profile unchanged", () => {
  beforeEach(() => void setMasterProfile(db, sampleCv));

  it("when it is cancelled, even if the agent tries to save afterwards", async () => {
    const before = getMasterProfile(db);
    const merged = clone();
    merged.header.title = "Changed";
    const scheduler = schedulerFor(
      agentRunning(async (tools, { signal }) => {
        await new Promise((resolve) => signal?.addEventListener("abort", resolve));
        await expect(tools.saveProfile(merged)).rejects.toThrow(/stopped/);
      }),
    );
    const started = scheduler.start(SETUP_EXTRACTION_KIND, { text: "Jane" });
    await flush();
    scheduler.cancel(started.id);
    await flush();
    await flush();

    expect(getRun(db, started.id)!.status).toBe("cancelled");
    expect(getMasterProfile(db)).toEqual(before);
  });

  it("when it is interrupted while waiting for the answers", async () => {
    const before = getMasterProfile(db);
    const scheduler = schedulerFor(agentRunning(async (tools) => void (await tools.ask([{ id: "a", text: "When?" }]))));
    const started = scheduler.start(SETUP_EXTRACTION_KIND, { text: "Jane" });
    await until(() => getRun(db, started.id)!.status === "waiting");
    sweepInterruptedRuns(db);

    expect(getRun(db, started.id)!.status).toBe("interrupted");
    expect(getMasterProfile(db)).toEqual(before);
  });
});

describe("importing a file, end to end", () => {
  /** A stand-in for Claude: reads the person's name off the first line of the imported text. */
  const nameFromFirstLine = () =>
    agentRunning(async (tools, { text }) => {
      const name = text.split("\n")[0].trim();
      const profile = clone();
      profile.header.name = name;
      await tools.saveProfile(profile);
    });

  it("turns the text of an imported PDF into a master profile", async () => {
    const { pdf } = await renderPdf("<html><body><h1>Ada Lovelace</h1><p>Analyst at the Engine Company</p></body></html>");
    const read = await readCvText({ bytes: pdf, name: "cv.pdf" });
    if (!read.ok) throw new Error("no text");

    const finished = await run(nameFromFirstLine(), { text: read.text });

    expect(finished.status).toBe("succeeded");
    expect(getMasterProfile(db)?.header.name).toBe("Ada Lovelace");
    expect(parseCv(getMasterProfile(db)).success).toBe(true);
  });

  it("turns the text of an imported DOCX into a master profile", async () => {
    const read = await readCvText({ bytes: await docxBytes(["Grace Hopper", "Rear Admiral"]), name: "cv.docx" });
    if (!read.ok) throw new Error("no text");

    const finished = await run(nameFromFirstLine(), { text: read.text });

    expect(finished.status).toBe("succeeded");
    expect(getMasterProfile(db)?.header.name).toBe("Grace Hopper");
    expect(parseCv(getMasterProfile(db)).success).toBe(true);
  });
});

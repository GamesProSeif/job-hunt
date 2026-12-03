import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { setTaskModel } from "@/agent/task-models";
import { createApplication, linkCvVersion } from "@/applications/applications";
import { setMasterProfile } from "@/cv/master-profile";
import { closePdfRenderer } from "@/cv/render-pdf";
import { createSampleCvVersion, sampleCv } from "@/cv/test-fixtures";
import { createCvVersion } from "@/cv/versions";
import { openDb, type Db } from "@/db/client";
import { createRunKindRegistry } from "@/runs/registry";
import { runKinds } from "@/runs/kinds";
import { createScheduler } from "@/runs/scheduler";
import { getRun, sweepInterruptedRuns } from "@/runs/store";
import { claudeCodeFound, runToCompletion } from "@/runs/test-support";
import { isFinalStatus } from "@/runs/types";
import type { CoverLetterAgent, CoverLetterAgentInput, CoverLetterTools } from "./claude-cover-letter-agent";
import { COVER_LETTER_BLOCKER_MESSAGES, coverLetterBlocker } from "./cover-letter-context";
import { getActiveCoverLetterRun, listCoverLetterRuns } from "./cover-letter-run";
import { getCoverLetter, saveCoverLetter } from "./cover-letters";
import { COVER_LETTER_KIND, createCoverLetterKind, type CoverLetterRunResult } from "./write-cover-letter";

const JD = "We are hiring an AI Engineer to build LLM features in TypeScript. You have 5 years of experience.";
const acme = { company: "Acme", position: "AI Engineer", channel: "Wellfound", appliedOn: "2026-11-30", jobDescription: JD };

let db: Db;
let applicationId: number;
beforeEach(() => {
  db = openDb(":memory:");
  createSampleCvVersion(db);
  setMasterProfile(db, sampleCv);
  applicationId = createApplication(db, acme, { draft: true }).id;
  linkCvVersion(db, applicationId, 1);
});
afterAll(closePdfRenderer);

const letter = (paragraphs = ["I build LLM features in TypeScript and would like to do it at Acme."]) => ({
  recipient: { company: "Acme" },
  greeting: "Dear Hiring Manager,",
  paragraphs,
  signOff: "Kind regards,",
});

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
async function until(condition: () => boolean) {
  for (let i = 0; i < 2000 && !condition(); i++) await new Promise((resolve) => setTimeout(resolve, 5));
  if (!condition()) throw new Error("timed out waiting");
}

/** An agent running `script` with the tools it is given, remembering what it was asked. */
function agentRunning(script: (tools: CoverLetterTools, input: CoverLetterAgentInput) => Promise<unknown>) {
  const calls: CoverLetterAgentInput[] = [];
  const agent: CoverLetterAgent = async (input) => {
    calls.push(input);
    await script(input.tools, input);
  };
  return Object.assign(agent, { calls });
}

const run = (agent: CoverLetterAgent, input: unknown = { applicationId }) => runToCompletion(db, createCoverLetterKind(agent), input);

/** Start a run that asks `ask` first, answer it with `answer`, and wait for the run to finish. */
async function runWithAnswer(script: (tools: CoverLetterTools) => Promise<unknown>, answer: string) {
  const scheduler = createScheduler({ db, kinds: createRunKindRegistry([createCoverLetterKind(agentRunning(script))]), checkClaude: claudeCodeFound });
  const started = scheduler.start(COVER_LETTER_KIND, { applicationId });
  await until(() => getRun(db, started.id)!.status === "waiting");
  scheduler.answer(started.id, { q1: answer });
  await until(() => isFinalStatus(getRun(db, started.id)!.status));
  return getRun(db, started.id)!;
}

describe("the cover letter run kind", () => {
  it("is a 10 minute Claude Code run of its own kind", () => {
    expect(createCoverLetterKind(agentRunning(async () => {}))).toMatchObject({
      id: "cover-letter",
      label: "Cover letter run",
      pluralLabel: "cover letter runs",
      usesClaudeCode: true,
      timeoutMs: 10 * 60 * 1000,
    });
  });

  it("gives the agent the cover letter task's model and Claude Code, and the context through its tools", async () => {
    setTaskModel(db, "cover-letter", "claude-opus-5-5");
    saveCoverLetter(db, applicationId, letter(["An older letter."]));
    const agent = agentRunning(async (tools) => {
      expect(tools.readContext()).toMatchObject({
        application: { id: applicationId, company: "Acme", position: "AI Engineer", jobDescription: JD },
        masterProfile: expect.objectContaining({ header: expect.objectContaining({ name: "Jane Doe" }) }),
        cvVersion: { id: 1, name: "Sample CV", cv: expect.objectContaining({ header: expect.objectContaining({ name: "Jane Doe" }) }) },
        currentLetter: { paragraphs: ["An older letter."] },
      });
    });

    expect((await run(agent)).status).toBe("failed"); // it never saved; the assertions above ran
    expect(agent.calls[0]).toMatchObject({ executablePath: "/usr/bin/claude", model: "claude-opus-5-5", application: { id: applicationId, company: "Acme", position: "AI Engineer" } });
  });

  it("defaults to the model chosen for the cover letter task", async () => {
    const agent = agentRunning(async () => {});
    await run(agent);
    expect(agent.calls[0].model).toBe("claude-sonnet-5-5");
  });

  it("is listed in the run kind registry", () => {
    expect(runKinds.require(COVER_LETTER_KIND)).toMatchObject({ label: "Cover letter run", usesClaudeCode: true });
  });
});

describe("what a cover letter run needs", () => {
  it("is blocked without a job description, a linked CV version or a master profile, in that order", () => {
    const ready = { jobDescription: "JD", cvVersionId: 1 };
    expect(coverLetterBlocker(ready, { hasMasterProfile: true })).toBeNull();
    expect(coverLetterBlocker({ ...ready, jobDescription: "  " }, { hasMasterProfile: true })).toBe("no-job-description");
    expect(coverLetterBlocker({ ...ready, cvVersionId: null }, { hasMasterProfile: true })).toBe("no-cv-version");
    expect(coverLetterBlocker(ready, { hasMasterProfile: false })).toBe("no-master-profile");
    expect(coverLetterBlocker({ jobDescription: "", cvVersionId: null }, { hasMasterProfile: false })).toBe("no-job-description");
    expect(coverLetterBlocker({ ...ready, cvVersionId: null }, { hasMasterProfile: false })).toBe("no-cv-version");
    expect(Object.values(COVER_LETTER_BLOCKER_MESSAGES).every((message) => message.length > 0)).toBe(true);
    expect(COVER_LETTER_BLOCKER_MESSAGES["no-cv-version"]).toMatch(/tailor a cv/i);
  });

  it("fails clearly, without asking the agent, for each blocker", async () => {
    const agent = agentRunning(async () => {});
    expect(await run(agent, { applicationId: 999 })).toMatchObject({ status: "failed", error: expect.stringContaining("no longer exists") });
    expect(await run(agent, {})).toMatchObject({ status: "failed", error: expect.stringContaining("without an application") });

    const noJd = createApplication(db, { ...acme, jobDescription: "" }, { draft: true }).id;
    linkCvVersion(db, noJd, 1);
    expect(await run(agent, { applicationId: noJd })).toMatchObject({ status: "failed", error: expect.stringContaining("job description") });

    // Other CV versions exist (the newest would be a fallback for the sender), but this application links none.
    const unlinked = createApplication(db, acme, { draft: true }).id;
    expect(await run(agent, { applicationId: unlinked })).toMatchObject({ status: "failed", error: expect.stringContaining("no CV version linked") });

    const noProfileDb = openDb(":memory:");
    createSampleCvVersion(noProfileDb);
    const other = createApplication(noProfileDb, acme, { draft: true }).id;
    linkCvVersion(noProfileDb, other, 1);
    expect(await runToCompletion(noProfileDb, createCoverLetterKind(agent), { applicationId: other })).toMatchObject({ status: "failed", error: expect.stringContaining("master profile") });
    expect(agent.calls).toHaveLength(0);
  });
});

describe("saving a letter", () => {
  it("saves a valid letter as the application's letter, and succeeds", async () => {
    const finished = await run(
      agentRunning(async (tools) => {
        expect(await tools.checkLetter(letter())).toMatchObject({ ok: true, report: { pageCount: 1 } });
        expect((await tools.saveLetter(letter())).ok).toBe(true);
      }),
    );

    expect(finished).toMatchObject({ status: "succeeded", result: { replacedExisting: false } satisfies CoverLetterRunResult });
    expect(getCoverLetter(db, applicationId)?.letter).toEqual(letter());
  });

  it("replaces the letter the application has, and records that it did", async () => {
    saveCoverLetter(db, applicationId, letter(["An older letter."]));
    const finished = await run(agentRunning(async (tools) => void (await tools.saveLetter(letter()))));

    expect(finished.result).toEqual({ replacedExisting: true });
    expect(getCoverLetter(db, applicationId)?.letter.paragraphs).toEqual(letter().paragraphs);
  });

  it("rejects a letter that fails the schema, listing each problem, and saves nothing", async () => {
    let result: { ok: boolean; problems?: string[] } | undefined;
    const finished = await run(agentRunning(async (tools) => void (result = await tools.saveLetter({ recipient: {}, greeting: "", paragraphs: [] }))));

    expect(result).toMatchObject({ ok: false, problems: expect.arrayContaining([expect.stringContaining("recipient.company"), expect.stringContaining("greeting"), expect.stringContaining("paragraphs")]) });
    expect(finished.status).toBe("failed");
    expect(getCoverLetter(db, applicationId)).toBeUndefined();
  });

  it("rejects a letter that runs past one page, then saves it shortened", async () => {
    const long = Array.from({ length: 30 }, () => "I enjoy building reliable, well tested software with a small team of kind and curious people. ".repeat(4));
    const results: { ok: boolean; problems?: string[] }[] = [];
    await run(
      agentRunning(async (tools) => {
        results.push(await tools.checkLetter(letter(long)));
        results.push(await tools.saveLetter(letter(long)));
        expect(getCoverLetter(db, applicationId)).toBeUndefined();
        results.push(await tools.saveLetter(letter()));
      }),
    );

    expect(results[0]).toMatchObject({ ok: false, problems: [expect.stringMatching(/\d+ pages.*one page/)] });
    expect(results[1].ok).toBe(false);
    expect(results[2].ok).toBe(true);
  });

  it("rejects a number the sources do not have, naming it, and saves nothing", async () => {
    const draft = letter(["I led 12 engineers.", "I have 5 years of experience and worked on 300 staff tools."]);
    let result: { ok: boolean; problems?: string[] } | undefined;
    const finished = await run(agentRunning(async (tools) => void (result = await tools.saveLetter(draft))));

    // 5 is in the job description and 300 in the master profile; 12 is in neither.
    expect(result).toMatchObject({ ok: false, problems: [expect.stringContaining("12")] });
    expect((result?.problems ?? []).join()).not.toMatch(/number (5|300)\b/);
    expect(finished.status).toBe("failed");
    expect(getCoverLetter(db, applicationId)).toBeUndefined();
  });

  it("reports every problem at once", async () => {
    let result: { ok: boolean; problems?: string[] } | undefined;
    const long = [`I led 77 engineers.`, ...Array.from({ length: 30 }, () => "I love building reliable software with a small team of curious people. ".repeat(4))];
    await run(agentRunning(async (tools) => void (result = await tools.checkLetter(letter(long)))));
    expect(result?.problems).toEqual([expect.stringContaining("number 77 (paragraphs.0)"), expect.stringMatching(/pages/)]);
  });

  it("takes numbers from the linked CV version, not from another version", async () => {
    const other = createCvVersion(db, { name: "Other", cv: { ...sampleCv, header: { ...sampleCv.header, title: "Wizard of 9999 spells" } } });
    let result: { ok: boolean } | undefined;
    await run(agentRunning(async (tools) => void (result = await tools.checkLetter(letter(["I have cast 9999 spells."])))));
    expect(result?.ok).toBe(false);

    linkCvVersion(db, applicationId, other.id);
    await run(agentRunning(async (tools) => void (result = await tools.checkLetter(letter(["I have cast 9999 spells."])))));
    expect(result?.ok).toBe(true);
  });

  it("accepts a number the user gave in an answer to this run's questions", async () => {
    const finished = await runWithAnswer(async (tools) => {
      await tools.ask([{ id: "why", text: "Why Acme?" }]);
      expect((await tools.saveLetter(letter(["I have mentored 14 engineers."]))).ok).toBe(true);
    }, "I mentored 14 engineers at a startup.");

    expect(finished.status).toBe("succeeded");
  });

  it("saves only once: a second save or check is refused", async () => {
    let second: { ok: boolean } | undefined;
    let check: { ok: boolean } | undefined;
    await run(
      agentRunning(async (tools) => {
        await tools.saveLetter(letter());
        second = await tools.saveLetter(letter(["Another."]));
        check = await tools.checkLetter(letter());
      }),
    );
    expect(second).toMatchObject({ ok: false });
    expect(check).toMatchObject({ ok: false });
    expect(getCoverLetter(db, applicationId)?.letter.paragraphs).toEqual(letter().paragraphs);
  });

  it("saves once even when the agent saves twice at the same time", async () => {
    let both: { ok: boolean }[] = [];
    await run(agentRunning(async (tools) => void (both = await Promise.all([tools.saveLetter(letter()), tools.saveLetter(letter(["Another."]))]))));
    expect(both.map((result) => result.ok)).toEqual([true, false]);
    expect(getCoverLetter(db, applicationId)?.letter.paragraphs).toEqual(letter().paragraphs);
  });

  it("never fails after the letter is saved, even when the agent then breaks", async () => {
    const finished = await run(
      agentRunning(async (tools) => {
        await tools.saveLetter(letter());
        throw new Error("The cover letter agent stopped (error_max_turns)");
      }),
    );
    expect(finished).toMatchObject({ status: "succeeded", result: { replacedExisting: false } });
  });
});

describe("a run that does not save", () => {
  it("fails and leaves the application's letter as it was when the agent ends without saving or breaks first", async () => {
    saveCoverLetter(db, applicationId, letter(["An older letter."]));

    const quiet = await run(agentRunning(async () => {}));
    expect(quiet).toMatchObject({ status: "failed", error: expect.stringContaining("without saving") });

    const broken = await run(
      agentRunning(async (tools) => {
        await tools.saveLetter({ greeting: "" });
        throw new Error("The cover letter agent stopped (error_max_turns)");
      }),
    );
    expect(broken).toMatchObject({ status: "failed", error: "The cover letter agent stopped (error_max_turns)" });
    expect(getCoverLetter(db, applicationId)?.letter.paragraphs).toEqual(["An older letter."]);
  });

  it("saves nothing once the run is cancelled", async () => {
    saveCoverLetter(db, applicationId, letter(["An older letter."]));
    const scheduler = createScheduler({
      db,
      checkClaude: claudeCodeFound,
      kinds: createRunKindRegistry([
        createCoverLetterKind(
          agentRunning(async (tools, { signal }) => {
            await new Promise((resolve) => signal?.addEventListener("abort", resolve));
            await expect(tools.saveLetter(letter())).rejects.toThrow(/stopped/);
          }),
        ),
      ]),
    });
    const started = scheduler.start(COVER_LETTER_KIND, { applicationId });
    await flush();
    scheduler.cancel(started.id);
    await flush();
    await flush();

    expect(getRun(db, started.id)!.status).toBe("cancelled");
    expect(getCoverLetter(db, applicationId)?.letter.paragraphs).toEqual(["An older letter."]);
  });
});

describe("asking questions", () => {
  it("asks a batch before the first draft and gives the agent the answers", async () => {
    let answers: unknown;
    const scheduler = createScheduler({
      db,
      checkClaude: claudeCodeFound,
      kinds: createRunKindRegistry([
        createCoverLetterKind(
          agentRunning(async (tools) => {
            answers = await tools.ask([{ id: "why", text: "Why Acme?" }, { id: "name", text: "Who is the hiring manager?" }]);
            await tools.saveLetter(letter());
          }),
        ),
      ]),
    });
    const started = scheduler.start(COVER_LETTER_KIND, { applicationId });
    await until(() => getRun(db, started.id)!.status === "waiting");
    scheduler.answer(started.id, { q1: "I love their mission", q2: "" });
    await until(() => isFinalStatus(getRun(db, started.id)!.status));

    expect(answers).toEqual({ answers: [{ id: "why", text: "I love their mission" }], skipped: ["name"] });
  });

  it("refuses ask_user after the first check, telling the agent to continue", async () => {
    let refusal: unknown;
    await run(
      agentRunning(async (tools) => {
        await tools.checkLetter(letter());
        refusal = await tools.ask([{ id: "late", text: "One more thing?" }]).catch((error: Error) => error.message);
      }),
    );
    expect(refusal).toMatch(/continue with what you have/i);
  });

  it("refuses ask_user after a save, and after a rejected save", async () => {
    const refusals: unknown[] = [];
    await run(
      agentRunning(async (tools) => {
        await tools.saveLetter({});
        refusals.push(await tools.ask([{ id: "a", text: "More?" }]).catch((error: Error) => error.message));
        await tools.saveLetter(letter());
        refusals.push(await tools.ask([{ id: "b", text: "Again?" }]).catch((error: Error) => error.message));
      }),
    );
    expect(refusals).toEqual([expect.stringMatching(/continue/i), expect.stringMatching(/continue/i)]);
  });

  it("does not ask again after a restart, and grounds the letter in the earlier answers", async () => {
    const kinds = createRunKindRegistry([
      createCoverLetterKind(
        agentRunning(async (tools, { priorAnswers }) => {
          if (priorAnswers.length === 0) {
            await tools.ask([{ id: "why", text: "Why Acme?" }]);
            await new Promise(() => {}); // hangs until the app closes
          }
          expect(priorAnswers).toMatchObject([{ text: "Why Acme?", answer: "They gave me 21 days of leave to volunteer." }]);
          expect((await tools.saveLetter(letter(["Acme offers 21 days to volunteer."]))).ok).toBe(true);
        }),
      ),
    ]);
    const first = createScheduler({ db, kinds, checkClaude: claudeCodeFound });
    const started = first.start(COVER_LETTER_KIND, { applicationId });
    await until(() => getRun(db, started.id)!.status === "waiting");
    first.answer(started.id, { q1: "They gave me 21 days of leave to volunteer." });
    await flush();
    sweepInterruptedRuns(db);

    const second = createScheduler({ db, kinds, checkClaude: claudeCodeFound });
    const restarted = second.restart(started.id);
    await until(() => isFinalStatus(getRun(db, restarted.id)!.status));

    expect(getRun(db, restarted.id)!.status).toBe("succeeded");
    expect(getCoverLetter(db, applicationId)?.letter.paragraphs).toEqual(["Acme offers 21 days to volunteer."]);
  });
});

describe("the cover letter runs of an application, as the editor needs it", () => {
  it("finds the application's queued, running or waiting run, and no other application's", () => {
    const other = createApplication(db, acme, { draft: true }).id;
    const scheduler = createScheduler({ db, checkClaude: claudeCodeFound, kinds: createRunKindRegistry([createCoverLetterKind(agentRunning(() => new Promise(() => {})))]) });
    expect(getActiveCoverLetterRun(db, applicationId)).toBeUndefined();

    const running = scheduler.start(COVER_LETTER_KIND, { applicationId });
    const queued = scheduler.start(COVER_LETTER_KIND, { applicationId: other });

    expect([running.status, queued.status]).toEqual(["running", "queued"]);
    expect(getActiveCoverLetterRun(db, applicationId)?.id).toBe(running.id);
    expect(getActiveCoverLetterRun(db, other)?.id).toBe(queued.id);
    expect(listCoverLetterRuns(db, applicationId).map((r) => r.id)).toEqual([running.id]);
  });

  it("lists finished runs newest first and no longer finds them as active", async () => {
    const first = await run(agentRunning(async () => {}));
    const second = await run(agentRunning(async (tools) => void (await tools.saveLetter(letter()))));

    expect(getActiveCoverLetterRun(db, applicationId)).toBeUndefined();
    expect(listCoverLetterRuns(db, applicationId).map((r) => [r.id, r.status])).toEqual([
      [second.id, "succeeded"],
      [first.id, "failed"],
    ]);
  });
});

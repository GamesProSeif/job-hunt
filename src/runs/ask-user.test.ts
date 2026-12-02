import { beforeEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "@/db/client";
import { manualClock } from "./clock";
import { listRunEvents } from "./events";
import { answeredQuestions, pendingQuestions, priorAnswersPrompt, type AnsweredQuestion, type AskQuestion, type AskResult } from "./questions";
import { createRunKindRegistry, defineRunKind, type RunContext } from "./registry";
import { createScheduler, NotRestartableError, NotWaitingError, type Scheduler } from "./scheduler";
import { getRun, sweepInterruptedRuns } from "./store";

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * A fake agent: its script is a function of the run's context, the input and the answers earlier attempts got. It asks
 * through `ctx.ask`, as the real `ask_user` tool does, and every run it starts is remembered.
 */
function fakeAgentKind(script: (ctx: RunContext, input: unknown, prior: readonly AnsweredQuestion[]) => Promise<unknown>) {
  const starts: { runId: number; input: unknown; prior: readonly AnsweredQuestion[] }[] = [];
  const kind = defineRunKind<unknown>({
    id: "agent",
    label: "Agent",
    pluralLabel: "agents",
    timeoutMs: 60_000,
    execute: (ctx, input) => {
      starts.push({ runId: ctx.runId, input, prior: ctx.priorAnswers });
      return script(ctx, input, ctx.priorAnswers);
    },
  });
  return { kind, starts };
}

let db: Db;
let clock: ReturnType<typeof manualClock>;
beforeEach(() => {
  db = openDb(":memory:");
  clock = manualClock(Date.parse("2026-12-02T08:00:00Z"));
});

function setup(kind: ReturnType<typeof fakeAgentKind>["kind"], limits?: { perKind: number; overall: number }): Scheduler {
  return createScheduler({ db, kinds: createRunKindRegistry([kind]), clock, ...(limits && { limits }) });
}

const statusOf = (id: number) => getRun(db, id)!.status;
const eventsOf = (id: number) => listRunEvents(db, id);
const batch: AskQuestion[] = [
  { id: "salary", text: "What salary floor?", hint: "Per year", suggestions: ["80k", "100k"] },
  { id: "visa", text: "Need visa sponsorship?" },
];

/** An agent that asks `batches` in turn and finishes with every result. */
const asker = (...batches: AskQuestion[][]) =>
  fakeAgentKind(async (ctx) => {
    const results: AskResult[] = [];
    for (const questions of batches) results.push(await ctx.ask(questions));
    return results;
  });

describe("ask_user", () => {
  it("puts the run in waiting, stores the questions, and keeps the slot", async () => {
    const agent = asker(batch);
    const scheduler = setup(agent.kind);
    const run = scheduler.start("agent", null);
    await flush();

    expect(statusOf(run.id)).toBe("waiting");
    expect(pendingQuestions(eventsOf(run.id))).toEqual([
      { id: "q1", text: "What salary floor?", hint: "Per year", suggestions: ["80k", "100k"] },
      { id: "q2", text: "Need visa sponsorship?", suggestions: [] },
    ]);
    expect(scheduler.start("agent", null).status).toBe("queued");
  });

  it("answering stores answer events, returns them to the agent, and sets the run running again", async () => {
    const agent = asker(batch);
    const scheduler = setup(agent.kind);
    const run = scheduler.start("agent", null);
    await flush();

    scheduler.answer(run.id, { q1: " 100k ", q2: "No" });
    await flush();

    expect(getRun(db, run.id)).toMatchObject({
      status: "succeeded",
      result: [{ answers: [{ id: "salary", text: "100k" }, { id: "visa", text: "No" }], skipped: [] }],
    });
    const events = eventsOf(run.id);
    expect(events.filter((event) => event.type === "answer")).toMatchObject([
      { id: "q1", text: "100k" },
      { id: "q2", text: "No" },
    ]);
    expect(events.filter((event) => event.type === "status").map((event) => event.type === "status" && event.state)).toEqual(["running", "waiting", "running", "succeeded"]);
    expect(pendingQuestions(events)).toEqual([]);
  });

  it("reports blank answers as skipped", async () => {
    const agent = asker(batch);
    const scheduler = setup(agent.kind);
    const run = scheduler.start("agent", null);
    await flush();

    scheduler.answer(run.id, { q1: "100k", q2: "   " });
    await flush();

    expect(getRun(db, run.id)?.result).toEqual([{ answers: [{ id: "salary", text: "100k" }], skipped: ["visa"] }]);
    expect(answeredQuestions(eventsOf(run.id))).toMatchObject([{ answer: "100k" }, { answer: null }]);
  });

  it("supports several calls in one run, keeping all answers", async () => {
    const agent = asker([batch[0]], [batch[1]]);
    const scheduler = setup(agent.kind);
    const run = scheduler.start("agent", null);
    await flush();
    scheduler.answer(run.id, { q1: "100k" });
    await flush();

    expect(statusOf(run.id)).toBe("waiting");
    expect(pendingQuestions(eventsOf(run.id))).toMatchObject([{ id: "q2", text: "Need visa sponsorship?" }]);
    scheduler.answer(run.id, { q2: "Yes" });
    await flush();

    expect(statusOf(run.id)).toBe("succeeded");
    expect(answeredQuestions(eventsOf(run.id)).map((question) => question.answer)).toEqual(["100k", "Yes"]);
  });

  it("refuses an answer for a run that is not waiting", async () => {
    const agent = asker(batch);
    const scheduler = setup(agent.kind);
    const run = scheduler.start("agent", null);
    await flush();
    scheduler.answer(run.id, { q1: "a", q2: "b" });

    expect(() => scheduler.answer(run.id, { q1: "again" })).toThrow(NotWaitingError);
  });

  it("does not count the time spent waiting towards the timeout", async () => {
    const agent = asker(batch);
    const scheduler = setup(agent.kind);
    const run = scheduler.start("agent", null);
    clock.advance(50_000);
    await flush();
    expect(statusOf(run.id)).toBe("waiting");

    clock.advance(3_600_000);
    expect(statusOf(run.id)).toBe("waiting");

    scheduler.answer(run.id, { q1: "a", q2: "b" });
    await flush();
    expect(statusOf(run.id)).toBe("succeeded");
  });

  it("times out on running time before and after waiting", async () => {
    let startAsking!: () => void;
    const agent = fakeAgentKind(async (ctx) => {
      await new Promise<void>((resolve) => (startAsking = resolve));
      await ctx.ask([batch[0]]);
      return new Promise(() => {});
    });
    const scheduler = setup(agent.kind);
    const run = scheduler.start("agent", null);
    clock.advance(50_000);
    startAsking();
    await flush();
    expect(statusOf(run.id)).toBe("waiting");
    clock.advance(3_600_000);
    scheduler.answer(run.id, { q1: "a" });
    await flush();

    clock.advance(9_000);
    expect(statusOf(run.id)).toBe("running");
    clock.advance(2_000);
    expect(statusOf(run.id)).toBe("failed");
  });

  it("cancelling a waiting run aborts the blocked call and frees the slot", async () => {
    let outcome: unknown;
    const agent = fakeAgentKind(async (ctx) => {
      try {
        await ctx.ask(batch);
      } catch (error) {
        outcome = error;
        throw error;
      }
    });
    const scheduler = setup(agent.kind);
    const run = scheduler.start("agent", null);
    const queued = scheduler.start("agent", null);
    await flush();

    scheduler.cancel(run.id);
    await flush();

    expect(statusOf(run.id)).toBe("cancelled");
    expect(outcome).toBeInstanceOf(Error);
    expect(statusOf(queued.id)).toBe("waiting");
  });
});

/**
 * An agent that works through `questions` one call each, skipping those its prior answers cover (as a well-prompted
 * agent does), then waits forever; `input.fail` makes it fail instead.
 */
function questionsInOrder(questions: AskQuestion[], { ignorePrior = false } = {}) {
  const asked: string[][] = [];
  const agent = fakeAgentKind(async (ctx, input, prior) => {
    if ((input as { fail?: boolean } | null)?.fail) throw new Error("boom");
    const known = new Set(prior.map((answered) => answered.text));
    asked.push([]);
    for (const question of questions) {
      if (!ignorePrior && known.has(question.text)) continue;
      asked.at(-1)!.push(question.text);
      await ctx.ask([question]);
    }
    return new Promise(() => {});
  });
  return { ...agent, asked };
}

/** Mark the active runs interrupted, as the startup sweep does after the app closes. */
function interrupt(id: number) {
  sweepInterruptedRuns(db);
  expect(statusOf(id)).toBe("interrupted");
}

const [salary, visa] = batch;
const extra: AskQuestion = { id: "extra", text: "Anything else?" };

describe("restart", () => {
  /** A run that was answered the salary question, then interrupted while waiting for the visa one. */
  async function interruptedAfterAnswering(agent = questionsInOrder([salary, visa])) {
    const scheduler = setup(agent.kind);
    const run = scheduler.start("agent", { search: "backend" });
    await flush();
    scheduler.answer(run.id, { q1: "100k" });
    await flush();
    interrupt(run.id);
    return { agent, scheduler, run };
  }

  it("starts a new attempt, linked to the interrupted run, with the same input", async () => {
    const { agent, scheduler, run } = await interruptedAfterAnswering();

    const restarted = scheduler.restart(run.id);

    expect(restarted).toMatchObject({ kind: "agent", input: { search: "backend" }, restartedFromId: run.id });
    expect(restarted.id).not.toBe(run.id);
    expect(agent.starts.at(-1)?.input).toEqual({ search: "backend" });
  });

  it("gives the new attempt every earlier answer, and never asks an answered question again", async () => {
    const { agent, scheduler, run } = await interruptedAfterAnswering();

    const restarted = scheduler.restart(run.id);
    await flush();

    expect(agent.starts.at(-1)?.prior).toEqual([{ text: "What salary floor?", hint: "Per year", answer: "100k" }]);
    expect(priorAnswersPrompt(agent.starts.at(-1)!.prior)).toContain("Answer: 100k");
    expect(agent.asked.at(-1)).toEqual(["Need visa sponsorship?"]);
    expect(pendingQuestions(eventsOf(restarted.id)).map((question) => question.text)).toEqual(["Need visa sponsorship?"]);
  });

  it("answers a repeated question from the earlier answer even when the agent ignores them", async () => {
    const { agent, scheduler, run } = await interruptedAfterAnswering(questionsInOrder([salary, visa], { ignorePrior: true }));

    const restarted = scheduler.restart(run.id);
    await flush();

    expect(agent.asked.at(-1)).toEqual(["What salary floor?", "Need visa sponsorship?"]);
    expect(pendingQuestions(eventsOf(restarted.id)).map((question) => question.text)).toEqual(["Need visa sponsorship?"]);
    expect(statusOf(restarted.id)).toBe("waiting");
  });

  it("carries answers through a chain of restarts, skipped questions included", async () => {
    const agent = questionsInOrder([salary, visa, extra]);
    const scheduler = setup(agent.kind);
    const first = scheduler.start("agent", null);
    await flush();
    scheduler.answer(first.id, { q1: "100k" });
    await flush();
    scheduler.answer(first.id, { q2: "" });
    await flush();
    interrupt(first.id);
    const second = scheduler.restart(first.id);
    await flush();
    scheduler.answer(second.id, { q1: "no" });
    await flush();
    interrupt(second.id);

    scheduler.restart(second.id);

    expect(agent.starts.at(-1)?.prior).toEqual([
      { text: "What salary floor?", hint: "Per year", answer: "100k" },
      { text: "Need visa sponsorship?", answer: null },
      { text: "Anything else?", answer: "no" },
    ]);
  });

  it("refuses to restart a failed or cancelled run", async () => {
    const agent = questionsInOrder([salary]);
    const scheduler = setup(agent.kind);
    const failed = scheduler.start("agent", { fail: true });
    await flush();
    const cancelled = scheduler.start("agent", null);
    scheduler.cancel(cancelled.id);

    expect([statusOf(failed.id), statusOf(cancelled.id)]).toEqual(["failed", "cancelled"]);
    expect(() => scheduler.restart(failed.id)).toThrow(NotRestartableError);
    expect(() => scheduler.restart(cancelled.id)).toThrow(NotRestartableError);
  });

  it("refuses to restart an interrupted run twice", async () => {
    const { scheduler, run } = await interruptedAfterAnswering();
    scheduler.restart(run.id);

    expect(() => scheduler.restart(run.id)).toThrow(NotRestartableError);
  });

  it("goes through the queue like any run", async () => {
    const { scheduler, run } = await interruptedAfterAnswering();
    const active = scheduler.start("agent", null);
    await flush();
    expect(statusOf(active.id)).toBe("waiting");

    const restarted = scheduler.restart(run.id);

    expect(restarted.status).toBe("queued");
    scheduler.cancel(active.id);
    expect(statusOf(restarted.id)).not.toBe("queued");
  });
});

describe("run again", () => {
  it("makes a new run of the same kind and input with no earlier answers, for a cancelled run", async () => {
    const agent = questionsInOrder([salary]);
    const scheduler = setup(agent.kind);
    const source = scheduler.start("agent", { n: 2 });
    await flush();
    scheduler.answer(source.id, { q1: "100k" });
    await flush();
    scheduler.cancel(source.id);

    const again = scheduler.runAgain(source.id);
    await flush();

    expect(again).toMatchObject({ kind: "agent", input: { n: 2 }, restartedFromId: null });
    expect(again.id).not.toBe(source.id);
    expect(agent.starts.at(-1)?.prior).toEqual([]);
    expect(agent.asked.at(-1)).toEqual(["What salary floor?"]);
  });

  it("carries no answers for a failed restart either", async () => {
    const agent = questionsInOrder([salary]);
    const scheduler = setup(agent.kind);
    const run = scheduler.start("agent", { fail: false });
    await flush();
    scheduler.answer(run.id, { q1: "100k" });
    await flush();
    interrupt(run.id);
    const restarted = scheduler.restart(run.id);
    scheduler.cancel(restarted.id);

    const again = scheduler.runAgain(restarted.id);

    expect(again.restartedFromId).toBeNull();
    expect(agent.starts.at(-1)?.prior).toEqual([]);
  });

  it("refuses a run that is still going or was interrupted", async () => {
    const agent = questionsInOrder([salary]);
    const scheduler = setup(agent.kind);
    const running = scheduler.start("agent", null);
    await flush();
    expect(() => scheduler.runAgain(running.id)).toThrow(NotRestartableError);
    interrupt(running.id);

    expect(() => scheduler.runAgain(running.id)).toThrow(NotRestartableError);
  });
});

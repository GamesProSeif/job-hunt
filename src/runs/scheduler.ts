import { checkClaudeCode, type ClaudeCodeCheck } from "@/agent/claude-code-check";
import type { Db } from "@/db/client";
import { startRunBudget, type RunBudget } from "./budget";
import { systemClock, type Clock } from "./clock";
import { appendRunEvent, listRunEvents } from "./events";
import { answeredQuestions, type AnsweredQuestion, type AskQuestion, type AskResult } from "./questions";
import { RunFailure, type ClaudeCodeFailureResult, type RunContext, type RunKind, type RunKindRegistry } from "./registry";
import { createRun, getRestartOf, getRun, listRunsWithStatus, updateRun, type Run } from "./store";
import { isActiveStatus, isFinalStatus, type RunEventInput, type RunStatus } from "./types";

/** At most this many active (running or waiting) runs of a kind, and in all. */
export const RUN_LIMITS = { perKind: 1, overall: 2 } as const;

export type RunLimits = { perKind: number; overall: number };

/** Where the scheduler logs runs starting and ending: the console (and so the log file) in the app, nowhere by default. */
export type RunLog = { info(...args: unknown[]): void; error(...args: unknown[]): void };
const silent: RunLog = { info() {}, error() {} };

export class RunNotFoundError extends Error {
  constructor(readonly runId: number) {
    super(`Run ${runId} not found.`);
    this.name = "RunNotFoundError";
  }
}

/** The run was asked to restart or run again, but is not in a state that allows it. */
export class NotRestartableError extends Error {
  constructor(
    readonly runId: number,
    message: string,
  ) {
    super(message);
    this.name = "NotRestartableError";
  }
}

/** Answers were submitted for a run that is not waiting for any (it was cancelled, or already answered). */
export class NotWaitingError extends Error {
  constructor(readonly runId: number) {
    super(`Run ${runId} is not waiting for an answer.`);
    this.name = "NotWaitingError";
  }
}

/** A batch of questions a run is blocked on. `submit` takes the user's answers by question event id. */
type PendingAsk = { submit(answers: Readonly<Record<string, string>>): void };

/** A run that is executing, in this process. */
type LiveRun = { controller: AbortController; budget: RunBudget; kind: RunKind; pending: PendingAsk | null };

export type Scheduler = {
  /**
   * Store a run of `kindId` with `input` and start it, or leave it queued when starting it would exceed a limit.
   * Returns the stored run (status `running` or `queued`). Throws `UnknownRunKindError` for an unknown kind.
   */
  start(kindId: string, input?: unknown, options?: { restartedFromId?: number }): Run;
  /**
   * Answer the questions a waiting run asked: `answers` maps each question event's id to the user's text (blank or
   * missing means skipped). Throws `RunNotFoundError`, or `NotWaitingError` when the run has no questions open.
   */
  answer(runId: number, answers: Readonly<Record<string, string>>): void;
  /**
   * Start a new attempt of an interrupted run, with its input and every answer given so far (in this run and the
   * attempts it restarts), through the queue. Throws `NotRestartableError` unless the run is interrupted and not yet restarted.
   */
  restart(runId: number): Run;
  /** Start a new run of the same kind and input as a failed or cancelled run, with no earlier answers. Throws `NotRestartableError` for other runs. */
  runAgain(runId: number): Run;
  /** Cancel a queued, running or waiting run (a running one is aborted and frees its slot at once). Other runs are returned unchanged. */
  cancel(runId: number): Run;
};

/**
 * Runs agent runs in this process: one active run per kind and two overall (`limits`), the rest queued and started
 * oldest first as slots free. A run's timeout counts only the time it spends running. The scheduler assumes it is the
 * only one using the database's runs, and that `sweepInterruptedRuns` ran at startup.
 */
export function createScheduler({
  db,
  kinds,
  clock = systemClock,
  limits = RUN_LIMITS,
  checkClaude = checkClaudeCode,
  log = silent,
}: {
  db: Db;
  kinds: RunKindRegistry;
  clock?: Clock;
  limits?: RunLimits;
  /** Checks the user's Claude Code when a run of a kind with `usesClaudeCode` leaves the queue; injected in tests. */
  checkClaude?: () => Promise<ClaudeCodeCheck>;
  log?: RunLog;
}): Scheduler {
  const live = new Map<number, LiveRun>();

  const now = () => new Date(clock.now());

  function record(runId: number, event: RunEventInput) {
    try {
      appendRunEvent(db, runId, event, now());
    } catch (error) {
      // Events are for display and restarts: a failed write must not stop the run.
      console.error(`Could not record an event of run ${runId}:`, error);
    }
  }

  function canStart(kindId: string): boolean {
    const active = listRunsWithStatus(db, "running", "waiting");
    return active.length < limits.overall && active.filter((run) => run.kind === kindId).length < limits.perKind;
  }

  /** Start every queued run that fits, oldest first. */
  function drain() {
    for (const run of listRunsWithStatus(db, "queued")) {
      if (kinds.get(run.kind) && canStart(run.kind)) launch(run);
    }
  }

  /** Leave the live state: record the final status (once) and free the slot. Returns false if the run was already settled. */
  function settle(runId: number, status: RunStatus, changes: { error?: string | null; result?: unknown } = {}): boolean {
    const entry = live.get(runId);
    if (!entry || !isActiveStatus(getRun(db, runId)!.status)) return false;
    live.delete(runId);
    entry.budget.stop();
    updateRun(db, runId, { status, finishedAt: now(), error: changes.error ?? null, ...(changes.result !== undefined && { result: changes.result }) });
    record(runId, { type: "status", state: status, ...(changes.error && { message: changes.error }) });
    const label = `Run ${runId} (${entry.kind.id}) ${status}`;
    if (status === "failed") log.error(`${label}: ${changes.error ?? "no reason given"}`);
    else log.info(label);
    return true;
  }

  /** The answers given in the attempts `run` restarts, oldest attempt first. */
  function priorAnswersOf(run: Run): AnsweredQuestion[] {
    const attempts: AnsweredQuestion[][] = [];
    const seen = new Set([run.id]);
    for (let id = run.restartedFromId; id !== null && !seen.has(id); ) {
      const earlier = getRun(db, id);
      if (!earlier) break;
      seen.add(id);
      attempts.unshift(answeredQuestions(listRunEvents(db, id)));
      id = earlier.restartedFromId;
    }
    return attempts.flat();
  }

  function launch(queued: Run) {
    const kind = kinds.require(queued.kind);
    const run = updateRun(db, queued.id, { status: "running", startedAt: now() });
    record(run.id, { type: "status", state: "running" });
    log.info(`Run ${run.id} (${kind.id}) started`);

    const controller = new AbortController();
    const budget = startRunBudget(clock, kind.timeoutMs, () => {
      const minutes = Math.round(kind.timeoutMs / 60_000);
      const settled = settle(run.id, "failed", { error: `The ${kind.label.toLowerCase()} did not finish within ${minutes} minutes of running.` });
      controller.abort();
      if (settled) drain();
    });
    const entry: LiveRun = { controller, budget, kind, pending: null };
    live.set(run.id, entry);
    const priorAnswers = priorAnswersOf(run);
    let questionCount = 0;

    function ask(questions: AskQuestion[]): Promise<AskResult> {
      return new Promise<AskResult>((resolve, reject) => {
        if (controller.signal.aborted) return reject(new Error("The run was stopped."));
        if (questions.length === 0) return reject(new Error("Ask at least one question."));
        if (new Set(questions.map((question) => question.id)).size !== questions.length) return reject(new Error("Question ids must be unique within a call."));
        if (entry.pending) return reject(new Error("The run is already waiting for answers."));

        // A question answered in an earlier attempt is never asked again: it gets that answer.
        const known = new Map<string, string | null>();
        const open: AskQuestion[] = [];
        for (const question of questions) {
          const earlier = priorAnswers.find((prior) => prior.text === question.text);
          if (earlier) known.set(question.id, earlier.answer);
          else open.push(question);
        }
        const result = (given: ReadonlyMap<string, string | null>): AskResult => {
          const answers: AskResult["answers"] = [];
          const skipped: string[] = [];
          for (const { id } of questions) {
            const text = given.get(id) ?? null;
            if (text === null) skipped.push(id);
            else answers.push({ id, text });
          }
          return { answers, skipped };
        };
        if (open.length === 0) return resolve(result(known));

        const eventIds = new Map(open.map((question) => [question.id, `q${++questionCount}`]));
        for (const question of open) {
          ctx.emit({
            type: "question",
            id: eventIds.get(question.id)!,
            text: question.text,
            ...(question.hint && { hint: question.hint }),
            ...(question.suggestions?.length && { options: question.suggestions }),
          });
        }
        const stop = () => {
          entry.pending = null;
          reject(new Error("The run was stopped while waiting for an answer."));
        };
        controller.signal.addEventListener("abort", stop, { once: true });
        entry.pending = {
          submit(answers) {
            controller.signal.removeEventListener("abort", stop);
            entry.pending = null;
            const given = new Map(known);
            for (const question of open) {
              const text = (answers[eventIds.get(question.id)!] ?? "").trim();
              ctx.emit({ type: "answer", id: eventIds.get(question.id)!, text });
              given.set(question.id, text === "" ? null : text);
            }
            ctx.setWaiting(false);
            resolve(result(given));
          },
        };
        ctx.setWaiting(true);
      });
    }

    const ctx: RunContext = {
      db,
      runId: run.id,
      signal: controller.signal,
      emit: (event) => {
        if (live.has(run.id)) record(run.id, event);
      },
      ask,
      priorAnswers,
      setWaiting: (waiting) => {
        const entry = live.get(run.id);
        if (!entry) return;
        const status = waiting ? "waiting" : "running";
        if (getRun(db, run.id)?.status === status) return;
        updateRun(db, run.id, { status });
        record(run.id, { type: "status", state: status });
        if (waiting) entry.budget.pause();
        else entry.budget.resume();
      },
    };

    void (async () => {
      if (kind.usesClaudeCode) {
        // The check is not running time: keep it out of the run's timeout.
        budget.pause();
        const claudeCode = await checkClaude();
        budget.resume();
        if (!claudeCode.ok) {
          throw new RunFailure(claudeCode.error.message, { claudeCodeError: claudeCode.error } satisfies ClaudeCodeFailureResult);
        }
        // Cancelled or out of time while checking: do not start.
        if (!live.has(run.id)) return undefined;
        ctx.claudeCode = { path: claudeCode.path, version: claudeCode.version };
      }
      return kind.execute(ctx, run.input);
    })().then(
      (result) => {
        if (settle(run.id, "succeeded", { result: result ?? null })) drain();
      },
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        if (settle(run.id, "failed", { error: message, result: error instanceof RunFailure ? error.result : undefined })) drain();
      },
    );
  }

  return {
    start(kindId, input, options) {
      kinds.require(kindId);
      // Anything older that could start already has (the queue is drained whenever a slot frees), so a fit means going first.
      const fits = canStart(kindId);
      const run = createRun(db, { kind: kindId, status: fits ? "running" : "queued", input, now: now(), restartedFromId: options?.restartedFromId ?? null });
      if (fits) launch(run);
      else record(run.id, { type: "status", state: "queued" });
      return getRun(db, run.id)!;
    },

    answer(runId, answers) {
      if (!getRun(db, runId)) throw new RunNotFoundError(runId);
      const pending = live.get(runId)?.pending;
      if (!pending) throw new NotWaitingError(runId);
      pending.submit(answers);
    },

    restart(runId) {
      const run = getRun(db, runId);
      if (!run) throw new RunNotFoundError(runId);
      if (run.status !== "interrupted") throw new NotRestartableError(runId, `Only an interrupted run can be restarted; run ${runId} is ${run.status}.`);
      if (getRestartOf(db, runId)) throw new NotRestartableError(runId, `Run ${runId} was already restarted.`);
      return this.start(run.kind, run.input, { restartedFromId: run.id });
    },

    runAgain(runId) {
      const run = getRun(db, runId);
      if (!run) throw new RunNotFoundError(runId);
      if (run.status !== "failed" && run.status !== "cancelled") {
        throw new NotRestartableError(runId, `Only a failed or cancelled run can be run again; run ${runId} is ${run.status}.`);
      }
      return this.start(run.kind, run.input);
    },

    cancel(runId) {
      const run = getRun(db, runId);
      if (!run) throw new RunNotFoundError(runId);
      if (isFinalStatus(run.status)) return run;
      const entry = live.get(runId);
      if (entry) {
        entry.controller.abort();
        settle(runId, "cancelled");
      } else {
        updateRun(db, runId, { status: "cancelled", finishedAt: now() });
        record(runId, { type: "status", state: "cancelled" });
      }
      drain();
      return getRun(db, runId)!;
    },
  };
}

import { checkClaudeCode, type ClaudeCodeCheck } from "@/agent/claude-code-check";
import type { Db } from "@/db/client";
import { startRunBudget, type RunBudget } from "./budget";
import { systemClock, type Clock } from "./clock";
import { appendRunEvent } from "./events";
import { RunFailure, type ClaudeCodeFailureResult, type RunContext, type RunKind, type RunKindRegistry } from "./registry";
import { createRun, getRun, listRunsWithStatus, updateRun, type Run } from "./store";
import { isActiveStatus, isFinalStatus, type RunEventInput, type RunStatus } from "./types";

/** At most this many active (running or waiting) runs of a kind, and in all. */
export const RUN_LIMITS = { perKind: 1, overall: 2 } as const;

export type RunLimits = { perKind: number; overall: number };

export class RunNotFoundError extends Error {
  constructor(readonly runId: number) {
    super(`Run ${runId} not found.`);
    this.name = "RunNotFoundError";
  }
}

/** A run that is executing, in this process. */
type LiveRun = { controller: AbortController; budget: RunBudget; kind: RunKind };

export type Scheduler = {
  /**
   * Store a run of `kindId` with `input` and start it, or leave it queued when starting it would exceed a limit.
   * Returns the stored run (status `running` or `queued`). Throws `UnknownRunKindError` for an unknown kind.
   */
  start(kindId: string, input?: unknown): Run;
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
}: {
  db: Db;
  kinds: RunKindRegistry;
  clock?: Clock;
  limits?: RunLimits;
  /** Checks the user's Claude Code when a run of a kind with `usesClaudeCode` leaves the queue; injected in tests. */
  checkClaude?: () => Promise<ClaudeCodeCheck>;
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
    return true;
  }

  function launch(queued: Run) {
    const kind = kinds.require(queued.kind);
    const run = updateRun(db, queued.id, { status: "running", startedAt: now() });
    record(run.id, { type: "status", state: "running" });

    const controller = new AbortController();
    const budget = startRunBudget(clock, kind.timeoutMs, () => {
      const minutes = Math.round(kind.timeoutMs / 60_000);
      const settled = settle(run.id, "failed", { error: `The ${kind.label.toLowerCase()} did not finish within ${minutes} minutes of running.` });
      controller.abort();
      if (settled) drain();
    });
    live.set(run.id, { controller, budget, kind });

    const ctx: RunContext = {
      db,
      runId: run.id,
      signal: controller.signal,
      emit: (event) => {
        if (live.has(run.id)) record(run.id, event);
      },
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
        const claudeCode = await checkClaude();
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
    start(kindId, input) {
      kinds.require(kindId);
      // Anything older that could start already has (the queue is drained whenever a slot frees), so a fit means going first.
      const fits = canStart(kindId);
      const run = createRun(db, { kind: kindId, status: fits ? "running" : "queued", input, now: now() });
      if (fits) launch(run);
      else record(run.id, { type: "status", state: "queued" });
      return getRun(db, run.id)!;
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

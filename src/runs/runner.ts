import { getDb } from "@/db/client";
import { logInfo } from "@/platform/log";
import { runKinds } from "./kinds";
import { requestRun, type RequestRunResult } from "./request";
import { createScheduler, type Scheduler } from "./scheduler";
import { listRunsWithStatus, sweepInterruptedRuns } from "./store";

const globalForRunner = globalThis as unknown as { jobHuntScheduler?: Scheduler };

/**
 * The app's scheduler. The first call in a server process first interrupts the runs the previous process left active
 * (see ADR-0005), so `instrumentation.ts` calls it at startup, before any run can be started.
 */
export function getScheduler(): Scheduler {
  if (!globalForRunner.jobHuntScheduler) {
    const db = getDb();
    sweepInterruptedRuns(db);
    globalForRunner.jobHuntScheduler = createScheduler({ db, kinds: runKinds, log: { info: logInfo, error: console.error } });
  }
  return globalForRunner.jobHuntScheduler;
}

/** Start a run of `kindId` with the app's scheduler: it runs now, or is queued when a limit is reached. */
export function startRun(kindId: string, input?: unknown) {
  return getScheduler().start(kindId, input);
}

/** Cancel a queued, running or waiting run. */
export function cancelRun(runId: number) {
  return getScheduler().cancel(runId);
}

/** Answer the questions a waiting run asked (see `Scheduler.answer`). */
export function answerRun(runId: number, answers: Readonly<Record<string, string>>) {
  getScheduler().answer(runId, answers);
}

/** Start a new attempt of an interrupted run with its earlier answers (see `Scheduler.restart`). */
export function restartRun(runId: number) {
  return getScheduler().restart(runId);
}

/** Start a new run like a failed or cancelled one, without earlier answers (see `Scheduler.runAgain`). */
export function runRunAgain(runId: number) {
  return getScheduler().runAgain(runId);
}

/** How many runs are waiting for the user's answers: the nav badge. */
export function countWaitingRuns(): number {
  getScheduler();
  return listRunsWithStatus(getDb(), "waiting").length;
}

/** Like `startRun`, but first checks Claude Code for a kind that uses it: on failure no run is created. */
export function requestRunOfKind(kindId: string, input?: unknown): Promise<RequestRunResult> {
  return requestRun({ scheduler: getScheduler(), kinds: runKinds }, kindId, input);
}

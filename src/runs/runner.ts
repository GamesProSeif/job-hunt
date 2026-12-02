import { getDb } from "@/db/client";
import { runKinds } from "./kinds";
import { requestRun, type RequestRunResult } from "./request";
import { createScheduler, type Scheduler } from "./scheduler";
import { sweepInterruptedRuns } from "./store";

const globalForRunner = globalThis as unknown as { jobHuntScheduler?: Scheduler };

/**
 * The app's scheduler. The first call in a server process first interrupts the runs the previous process left active
 * (see ADR-0005), so `instrumentation.ts` calls it at startup, before any run can be started.
 */
export function getScheduler(): Scheduler {
  if (!globalForRunner.jobHuntScheduler) {
    const db = getDb();
    sweepInterruptedRuns(db);
    globalForRunner.jobHuntScheduler = createScheduler({ db, kinds: runKinds });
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

/** Like `startRun`, but first checks Claude Code for a kind that uses it: on failure no run is created. */
export function requestRunOfKind(kindId: string, input?: unknown): Promise<RequestRunResult> {
  return requestRun({ scheduler: getScheduler(), kinds: runKinds }, kindId, input);
}

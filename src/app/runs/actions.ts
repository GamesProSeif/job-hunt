"use server";

import { refresh } from "next/cache";
import { answerRun, cancelRun, restartRun, runRunAgain } from "@/runs/runner";
import { NotRestartableError, NotWaitingError, RunNotFoundError } from "@/runs/scheduler";

/** Whether a run action went through, or why not. */
export type RunActionResult = { status: "done" } | { status: "error"; message: string };

/** Turn the errors a stale page can cause into a message; anything else is a bug and is thrown. */
function runActionError(error: unknown): RunActionResult {
  if (error instanceof RunNotFoundError) return { status: "error", message: `${error.message} Refresh the page.` };
  if (error instanceof NotWaitingError) return { status: "error", message: "This run is no longer waiting for answers. Refresh the page." };
  if (error instanceof NotRestartableError) return { status: "error", message: `${error.message} Refresh the page.` };
  throw error;
}

/** Cancel a queued, running or waiting run: a running agent is aborted, and its slot goes to the next queued run. */
export async function cancelRunAction(runId: number): Promise<RunActionResult> {
  try {
    cancelRun(runId);
  } catch (error) {
    return runActionError(error);
  }
  refresh();
  return { status: "done" };
}

/**
 * Answer the questions a waiting run asked. `answers` maps each question's id to the text typed; blank or missing means
 * skipped. The run goes back to running and the agent gets the answers.
 */
export async function answerRunAction(runId: number, answers: Record<string, string>): Promise<RunActionResult> {
  try {
    answerRun(runId, answers);
  } catch (error) {
    return runActionError(error);
  }
  refresh();
  return { status: "done" };
}

/** Restart an interrupted run: a new attempt with every earlier answer in its prompt, through the queue. */
export async function restartRunAction(runId: number): Promise<RunActionResult> {
  try {
    restartRun(runId);
  } catch (error) {
    return runActionError(error);
  }
  refresh();
  return { status: "done" };
}

/** Run again a failed or cancelled run: a new run of the same kind and input, with no earlier answers, through the queue. */
export async function runAgainAction(runId: number): Promise<RunActionResult> {
  try {
    runRunAgain(runId);
  } catch (error) {
    return runActionError(error);
  }
  refresh();
  return { status: "done" };
}

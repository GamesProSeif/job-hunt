"use server";

import { refresh } from "next/cache";
import { cancelRun } from "@/runs/runner";
import { RunNotFoundError } from "@/runs/scheduler";

/** Whether a run was cancelled, or why not. */
export type CancelRunResult = { status: "done" } | { status: "error"; message: string };

/** Cancel a queued, running or waiting run: a running agent is aborted, and its slot goes to the next queued run. */
export async function cancelRunAction(runId: number): Promise<CancelRunResult> {
  try {
    cancelRun(runId);
  } catch (error) {
    if (error instanceof RunNotFoundError) return { status: "error", message: `${error.message} Refresh the page.` };
    throw error;
  }
  refresh();
  return { status: "done" };
}

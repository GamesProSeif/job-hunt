"use server";

import { refresh } from "next/cache";
import type { ClaudeCodeError } from "@/agent/claude-code-check";
import type { CoverLetterBlocker } from "@/cover-letters/cover-letter-context";
import { getActiveCoverLetterRun, startCoverLetter } from "@/cover-letters/cover-letter-run";
import { getDb } from "@/db/client";

/** Whether a cover letter run started (now, or queued), was already running, or why not. */
export type StartCoverLetterActionResult =
  | { status: "started"; runId: number }
  /** A cover letter run for this application is queued, running or waiting; no second one was started. */
  | { status: "already-active"; runId: number }
  | { status: "blocked"; reason: CoverLetterBlocker | "not-found" }
  /** Claude Code is missing or too old; no run was created. */
  | { status: "claude-code"; error: ClaudeCodeError };

/**
 * Start a cover letter run for the application. The agent runs in the server process, so this returns at once; the
 * cover letter editor follows the run's events. The editor asks the user to confirm first when the run would replace
 * the application's letter or discard unsaved changes.
 */
export async function startCoverLetterAction(applicationId: number): Promise<StartCoverLetterActionResult> {
  const active = getActiveCoverLetterRun(getDb(), applicationId);
  if (active) return { status: "already-active", runId: active.id };
  const started = await startCoverLetter(applicationId);
  if (started.status === "started") {
    refresh();
    return { status: "started", runId: started.run.id };
  }
  return started;
}

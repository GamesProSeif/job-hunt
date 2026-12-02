"use server";

import { refresh } from "next/cache";
import type { ClaudeCodeError } from "@/agent/claude-code-check";
import { getDb } from "@/db/client";
import { getActiveTailorCvRun, startTailorCv, type TailorCvBlocker } from "@/tailoring/tailor-cv-run";

/** Whether a tailoring run started (now, or queued), was already running, or why not. */
export type StartTailorCvActionResult =
  | { status: "started"; runId: number }
  /** A tailoring run for this application is queued, running or waiting; no second one was started. */
  | { status: "already-active"; runId: number }
  | { status: "blocked"; reason: TailorCvBlocker | "not-found" }
  /** Claude Code is missing or too old; no run was created. */
  | { status: "claude-code"; error: ClaudeCodeError };

/**
 * Start a tailoring run for the application. The agent runs in the server process, so this returns at once; the
 * application page follows the run's events. The page asks the user to confirm first when the run would replace the
 * application's CV version.
 */
export async function startTailorCvAction(applicationId: number): Promise<StartTailorCvActionResult> {
  const active = getActiveTailorCvRun(getDb(), applicationId);
  if (active) return { status: "already-active", runId: active.id };
  const started = await startTailorCv(applicationId);
  if (started.status === "started") {
    refresh();
    return { status: "started", runId: started.run.id };
  }
  return started;
}

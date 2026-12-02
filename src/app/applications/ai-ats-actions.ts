"use server";

import { refresh } from "next/cache";
import type { ClaudeCodeError } from "@/agent/claude-code-check";
import { getDb } from "@/db/client";
import { getActiveAiAtsCheckRun, startAiAtsCheck, type AiAtsCheckBlocker } from "@/tailoring/ai-ats-run";

/** Whether an AI ATS check started (now, or queued), was already running, or why not. */
export type StartAiAtsCheckActionResult =
  | { status: "started"; runId: number }
  /** A check for this application is queued, running or waiting; no second one was started. */
  | { status: "already-active"; runId: number }
  | { status: "blocked"; reason: AiAtsCheckBlocker | "not-found" }
  /** Claude Code is missing or too old; no run was created. */
  | { status: "claude-code"; error: ClaudeCodeError };

/**
 * Start an AI ATS check of the application's current CV version. The agent runs in the server process, so this returns
 * at once; the application page follows the run's events.
 */
export async function startAiAtsCheckAction(applicationId: number): Promise<StartAiAtsCheckActionResult> {
  const active = getActiveAiAtsCheckRun(getDb(), applicationId);
  if (active) return { status: "already-active", runId: active.id };
  const started = await startAiAtsCheck(applicationId);
  if (started.status === "started") {
    refresh();
    return { status: "started", runId: started.run.id };
  }
  return started;
}

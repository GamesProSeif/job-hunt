import type { ClaudeCodeError } from "@/agent/claude-code-check";
import { getApplication } from "@/applications/applications";
import { getDb, type Db } from "@/db/client";
import { requestRunOfKind } from "@/runs/runner";
import { listRuns, type Run } from "@/runs/store";
import { isActiveStatus } from "@/runs/types";
import { AI_ATS_CHECK_KIND, type AiAtsCheckInput } from "./ai-ats-check";

/** Why an AI ATS check cannot start for an application. */
export type AiAtsCheckBlocker = "no-cv-version" | "no-job-description";

/** The reason to show when the check cannot start. */
export const AI_ATS_CHECK_BLOCKER_MESSAGES: Record<AiAtsCheckBlocker, string> = {
  "no-cv-version": "This application has no CV version to check yet.",
  "no-job-description": "This application has no job description to check the CV against. Add one with Edit.",
};

/** What stops an AI ATS check for the application, if anything: the CV version first, then the job description. */
export function aiAtsCheckBlocker(application: { cvVersionId: number | null; jobDescription: string }): AiAtsCheckBlocker | null {
  if (application.cvVersionId === null) return "no-cv-version";
  if (!application.jobDescription.trim()) return "no-job-description";
  return null;
}

/** The application's AI ATS check runs, newest first. */
export function listAiAtsCheckRuns(db: Db, applicationId: number): Run[] {
  return listRuns(db).filter((run) => run.kind === AI_ATS_CHECK_KIND && (run.input as Partial<AiAtsCheckInput> | null)?.applicationId === applicationId);
}

/** The application's queued, running or waiting AI ATS check run, if there is one. */
export function getActiveAiAtsCheckRun(db: Db, applicationId: number): Run | undefined {
  return listAiAtsCheckRuns(db, applicationId).find((run) => run.status === "queued" || isActiveStatus(run.status));
}

/** Whether an AI ATS check started, or why not. */
export type StartAiAtsCheckResult =
  | { status: "started"; run: Run }
  /** The application is gone, or has no CV version or job description. */
  | { status: "blocked"; reason: AiAtsCheckBlocker | "not-found" }
  /** Claude Code is missing or too old; no run was created. */
  | { status: "claude-code"; error: ClaudeCodeError };

/**
 * Start an AI ATS check run for the application's current CV version, through the app's scheduler (it runs now, or
 * queues behind other runs). The application page's button calls it; the in-app tailoring run (#8) is to call it after saving a version, and the CLI never does.
 */
export async function startAiAtsCheck(applicationId: number): Promise<StartAiAtsCheckResult> {
  const application = getApplication(getDb(), applicationId);
  if (!application) return { status: "blocked", reason: "not-found" };
  const blocker = aiAtsCheckBlocker(application);
  if (blocker !== null) return { status: "blocked", reason: blocker };
  const input: AiAtsCheckInput = { applicationId, cvVersionId: application.cvVersionId! };
  const requested = await requestRunOfKind(AI_ATS_CHECK_KIND, input);
  return requested.ok ? { status: "started", run: requested.run } : { status: "claude-code", error: requested.error };
}

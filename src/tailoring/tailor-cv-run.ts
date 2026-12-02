import type { ClaudeCodeError } from "@/agent/claude-code-check";
import { getDb, type Db } from "@/db/client";
import { getApplication } from "@/applications/applications";
import { getMasterProfile } from "@/cv/master-profile";
import { requestRunOfKind } from "@/runs/runner";
import { listRuns, type Run } from "@/runs/store";
import { isActiveStatus } from "@/runs/types";
import { TAILOR_CV_KIND, type TailorCvInput } from "./tailor-cv";

/** Why a tailoring run cannot start for an application. */
export type TailorCvBlocker = "no-job-description" | "no-master-profile";

/** The reason to show when a tailoring run cannot start. */
export const TAILOR_CV_BLOCKER_MESSAGES: Record<TailorCvBlocker, string> = {
  "no-job-description": "This application has no job description to tailor the CV against. Add one with Edit.",
  "no-master-profile": "There is no master profile to tailor from yet. Fill it in on the Profile page.",
};

/** What stops a tailoring run for the application, if anything: the job description first, then the master profile. */
export function tailorCvBlocker(application: { jobDescription: string }, { hasMasterProfile }: { hasMasterProfile: boolean }): TailorCvBlocker | null {
  if (!application.jobDescription.trim()) return "no-job-description";
  if (!hasMasterProfile) return "no-master-profile";
  return null;
}

/** The application's tailoring runs, newest first. */
export function listTailorCvRuns(db: Db, applicationId: number): Run[] {
  return listRuns(db).filter((run) => run.kind === TAILOR_CV_KIND && (run.input as Partial<TailorCvInput> | null)?.applicationId === applicationId);
}

/** The application's queued, running or waiting tailoring run, if there is one. */
export function getActiveTailorCvRun(db: Db, applicationId: number): Run | undefined {
  return listTailorCvRuns(db, applicationId).find((run) => run.status === "queued" || isActiveStatus(run.status));
}

/** Whether a tailoring run started, or why not. */
export type StartTailorCvResult =
  | { status: "started"; run: Run }
  /** The application is gone, has no job description, or there is no master profile. */
  | { status: "blocked"; reason: TailorCvBlocker | "not-found" }
  /** Claude Code is missing or too old; no run was created. */
  | { status: "claude-code"; error: ClaudeCodeError };

/**
 * Start a tailoring run for the application through the app's scheduler (it runs now, or queues behind other runs). The
 * application page's button calls it, after asking the user to confirm when the run would replace a CV version.
 */
export async function startTailorCv(applicationId: number): Promise<StartTailorCvResult> {
  const db = getDb();
  const application = getApplication(db, applicationId);
  if (!application) return { status: "blocked", reason: "not-found" };
  const blocker = tailorCvBlocker(application, { hasMasterProfile: getMasterProfile(db) !== undefined });
  if (blocker !== null) return { status: "blocked", reason: blocker };
  const requested = await requestRunOfKind(TAILOR_CV_KIND, { applicationId } satisfies TailorCvInput);
  return requested.ok ? { status: "started", run: requested.run } : { status: "claude-code", error: requested.error };
}

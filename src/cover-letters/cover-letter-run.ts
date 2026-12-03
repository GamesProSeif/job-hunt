import type { ClaudeCodeError } from "@/agent/claude-code-check";
import { getApplication } from "@/applications/applications";
import { getMasterProfile } from "@/cv/master-profile";
import { getDb, type Db } from "@/db/client";
import { requestRunOfKind } from "@/runs/runner";
import { listRuns, type Run } from "@/runs/store";
import { isActiveStatus } from "@/runs/types";
import { coverLetterBlocker, type CoverLetterBlocker } from "./cover-letter-context";
import { COVER_LETTER_KIND, type CoverLetterRunInput } from "./write-cover-letter";

/** The application's cover letter runs, newest first. */
export function listCoverLetterRuns(db: Db, applicationId: number): Run[] {
  return listRuns(db).filter((run) => run.kind === COVER_LETTER_KIND && (run.input as Partial<CoverLetterRunInput> | null)?.applicationId === applicationId);
}

/** The application's queued, running or waiting cover letter run, if there is one. */
export function getActiveCoverLetterRun(db: Db, applicationId: number): Run | undefined {
  return listCoverLetterRuns(db, applicationId).find((run) => run.status === "queued" || isActiveStatus(run.status));
}

/** Whether a cover letter run started, or why not. */
export type StartCoverLetterResult =
  | { status: "started"; run: Run }
  /** The application is gone, has no job description or linked CV version, or there is no master profile. */
  | { status: "blocked"; reason: CoverLetterBlocker | "not-found" }
  /** Claude Code is missing or too old; no run was created. */
  | { status: "claude-code"; error: ClaudeCodeError };

/**
 * Start a cover letter run for the application through the app's scheduler (it runs now, or queues behind other runs).
 * The cover letter editor's button calls it, after asking the user to confirm when the run would replace a letter or
 * discard unsaved changes.
 */
export async function startCoverLetter(applicationId: number): Promise<StartCoverLetterResult> {
  const db = getDb();
  const application = getApplication(db, applicationId);
  if (!application) return { status: "blocked", reason: "not-found" };
  const blocker = coverLetterBlocker(application, { hasMasterProfile: getMasterProfile(db) !== undefined });
  if (blocker !== null) return { status: "blocked", reason: blocker };
  const requested = await requestRunOfKind(COVER_LETTER_KIND, { applicationId } satisfies CoverLetterRunInput);
  return requested.ok ? { status: "started", run: requested.run } : { status: "claude-code", error: requested.error };
}

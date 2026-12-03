import type { ClaudeCodeError } from "@/agent/claude-code-check";
import type { Db } from "@/db/client";
import { requestRunOfKind } from "@/runs/runner";
import { getLatestRun, type Run } from "@/runs/store";
import { isActiveStatus } from "@/runs/types";
import { SETUP_EXTRACTION_KIND, type SetupExtractionRunInput } from "./setup-extraction";

/** The latest setup extraction run, if there is one: the gap interview step shows it. */
export function getLatestSetupExtractionRun(db: Db): Run | undefined {
  return getLatestRun(db, SETUP_EXTRACTION_KIND);
}

/** Whether a setup extraction run is queued, running or waiting. */
export function isSetupExtractionActive(run: Run | undefined): boolean {
  return run !== undefined && (run.status === "queued" || isActiveStatus(run.status));
}

/** Whether a setup extraction run started, or why not. */
export type StartSetupExtractionResult =
  | { status: "started"; run: Run }
  /** One is already queued, running or waiting; no second one was started. */
  | { status: "already-active"; run: Run }
  /** Claude Code is missing or too old; no run was created. */
  | { status: "claude-code"; error: ClaudeCodeError };

/** Start a setup extraction run over `text` through the app's scheduler (it runs now, or queues behind other runs). */
export async function startSetupExtraction(db: Db, text: string): Promise<StartSetupExtractionResult> {
  const latest = getLatestSetupExtractionRun(db);
  if (latest && isSetupExtractionActive(latest)) return { status: "already-active", run: latest };
  const requested = await requestRunOfKind(SETUP_EXTRACTION_KIND, { text } satisfies SetupExtractionRunInput);
  return requested.ok ? { status: "started", run: requested.run } : { status: "claude-code", error: requested.error };
}

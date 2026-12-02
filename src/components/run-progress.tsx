"use client";

import { Loader } from "@/components/ai-elements/loader";
import { CancelRunButton } from "@/components/cancel-run-button";
import { ClaudeCodeErrorAlert } from "@/components/claude-code-error";
import { RerunButton } from "@/components/rerun-button";
import { RunQuestionsForm } from "@/components/run-questions-form";
import { RunStatusBadge } from "@/components/run-status-badge";
import { RunTranscript } from "@/components/run-transcript";
import { statusFromEvents, useRunEvents } from "@/components/use-run-events";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { pendingQuestions } from "@/runs/questions";
import { isActiveStatus, type RunEvent } from "@/runs/types";
import type { RunSummary } from "@/runs/view";

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** What a kind's run progress says in its own words. */
export type RunProgressLabels = {
  /** Beside the loader while the agent works: "Reading the CV against the job description…". */
  working: string;
  /** In the empty transcript until the first event: "Starting the check…". */
  starting: string;
  /** The title of the error shown when the run failed: "The AI ATS check failed". */
  failed: string;
};

/**
 * An agent run's progress on the page of the feature that started it: its status, cancel while it is queued or active,
 * its queue place, restart when interrupted, the agent's conversation while it works, the shared question form while it
 * waits for answers, and its error when it failed. Follows the live event stream; a finished run renders from stored events.
 */
export function RunProgress({ run, events, labels }: { run: RunSummary; events: RunEvent[]; labels: RunProgressLabels }) {
  const live = useRunEvents(run.id, events, run.status);
  const status = statusFromEvents(live, run.status);
  const active = isActiveStatus(status);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <RunStatusBadge status={status} />
        {(active || status === "queued") && <CancelRunButton runId={run.id} />}
        {status === "queued" && <span className="text-sm text-muted-foreground">Queued at position {run.queuePosition ?? 1}.</span>}
        {status === "running" && (
          <span className="flex items-center gap-2 text-sm">
            <Loader size={14} />
            {labels.working}
          </span>
        )}
        {status === "cancelled" && <span className="text-sm text-muted-foreground">Cancelled {formatTime(run.finishedAt ?? run.createdAt)}.</span>}
        {status === "interrupted" && (
          <>
            <span className="text-sm text-muted-foreground">Interrupted: the app closed before it finished.</span>
            <RerunButton runId={run.id} mode="restart" />
          </>
        )}
      </div>
      {status !== "queued" && <RunTranscript events={live} status={status} startingLabel={labels.starting} className="h-64" />}
      {status === "waiting" && <RunQuestionsForm runId={run.id} questions={pendingQuestions(live)} />}
      {status === "failed" && !run.claudeCodeError && (
        <Alert variant="destructive">
          <AlertTitle>{labels.failed}</AlertTitle>
          <AlertDescription className="whitespace-pre-wrap">{run.error}</AlertDescription>
        </Alert>
      )}
      {status === "failed" && run.claudeCodeError && <ClaudeCodeErrorAlert error={run.claudeCodeError} />}
    </div>
  );
}

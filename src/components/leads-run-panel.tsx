"use client";

import { useState, useTransition, type ReactNode } from "react";
import { Loader2Icon, SearchIcon } from "lucide-react";
import { startLeadsRunAction } from "@/app/leads/actions";
import type { ClaudeCodeError } from "@/agent/claude-code-check";
import { ClaudeCodeErrorAlert } from "@/components/claude-code-error";
import { LeadSearchPanel, type LeadsRunSummary } from "@/components/lead-search-panel";
import { CancelRunButton } from "@/components/cancel-run-button";
import { RerunButton } from "@/components/rerun-button";
import { RefreshWhileActive } from "@/components/refresh-while-active";
import { Button } from "@/components/ui/button";
import { isActiveStatus, type RunEvent } from "@/runs/types";

export type { LeadsRunSummary };

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** Starts a leads search and shows the latest run: its queue place or live progress while it is active, else its outcome. */
export function LeadsRunPanel({
  run,
  events,
  limits,
  questionSlot,
}: {
  run: LeadsRunSummary | null;
  events: RunEvent[];
  limits: string;
  /** Shown while the run waits for an answer (the shared question form). */
  questionSlot?: ReactNode;
}) {
  const [pending, startTransition] = useTransition();
  const [claudeCodeError, setClaudeCodeError] = useState<ClaudeCodeError | null>(null);
  const queued = run?.status === "queued";
  const active = run !== null && isActiveStatus(run.status);

  function start() {
    setClaudeCodeError(null);
    startTransition(async () => {
      const result = await startLeadsRunAction();
      if (result.status === "claude-code") setClaudeCodeError(result.error);
    });
  }

  return (
    <div className="space-y-3">
      <RefreshWhileActive active={queued} />
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={start} disabled={pending}>
          {pending || active ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <SearchIcon data-icon="inline-start" />}
          {queued || active ? "Queue another search" : "Find leads"}
        </Button>
        <p className="text-sm text-muted-foreground">
          {!run && "No search has run yet."}
          {queued && `Queued at position ${run.queuePosition ?? 1}, since ${limits}.`}
          {active && `Started ${formatTime(run.startedAt ?? run.createdAt)}.`}
          {run?.status === "succeeded" &&
            `Last search ${formatTime(run.finishedAt ?? run.createdAt)}: ${run.leadsFound} ${run.leadsFound === 1 ? "lead" : "leads"} found, ${run.leadsAdded} new.`}
          {run?.status === "failed" && `Last search failed ${formatTime(run.finishedAt ?? run.createdAt)}.`}
          {run?.status === "cancelled" && `Last search was cancelled ${formatTime(run.finishedAt ?? run.createdAt)}.`}
          {run?.status === "interrupted" && `Last search was interrupted ${formatTime(run.finishedAt ?? run.createdAt)}: the app closed before it finished.`}
        </p>
      </div>
      {queued && <CancelRunButton runId={run.id} />}
      {/* Restart (interrupted) and Run again (failed, cancelled) (#16) */}
      {run?.status === "interrupted" && <RerunButton runId={run.id} mode="restart" />}
      {(run?.status === "failed" || run?.status === "cancelled") && <RerunButton runId={run.id} mode="run-again" />}
      {run && !queued && <LeadSearchPanel key={run.id} run={run} events={events} questionSlot={questionSlot} />}
      {run?.status === "failed" && run.claudeCodeError && <ClaudeCodeErrorAlert error={run.claudeCodeError} />}
      {claudeCodeError && <ClaudeCodeErrorAlert error={claudeCodeError} />}
    </div>
  );
}

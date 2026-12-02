"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckIcon, CircleIcon, Loader2Icon, SearchIcon } from "lucide-react";
import { startLeadsRunAction } from "@/app/leads/actions";
import type { ClaudeCodeError } from "@/agent/claude-code-check";
import { ClaudeCodeErrorAlert } from "@/components/claude-code-error";
import { estimateProgress, type LeadRunProgress } from "@/leads/progress";
import type { LeadsRunSnapshot } from "@/leads/run-events";
import type { DroppedLead, LeadRunStatus } from "@/leads/schema";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Progress, ProgressLabel, ProgressValue } from "@/components/ui/progress";

/** The latest run, as the page passes it (dates as ISO strings). */
export type LeadsRunSummary = {
  id: number;
  status: LeadRunStatus;
  startedAt: string;
  finishedAt: string | null;
  error: string | null;
  leadsFound: number;
  leadsAdded: number;
  droppedLeads: DroppedLead[];
  progress: LeadRunProgress | null;
};

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** "about 4 min", "less than a minute". */
function formatDuration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  return minutes < 1 ? "less than a minute" : `about ${minutes} min`;
}

function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * The running search's latest snapshot, streamed from the server. When the run finishes, the page is refreshed so
 * the new leads and the final status show.
 */
function useRunSnapshot(run: LeadsRunSummary): LeadsRunSnapshot {
  const router = useRouter();
  const [snapshot, setSnapshot] = useState<LeadsRunSnapshot>(run);

  useEffect(() => {
    const events = new EventSource(`/leads/runs/${run.id}/events`);
    const finish = () => {
      events.close();
      router.refresh();
    };
    events.onmessage = (event) => {
      const next = JSON.parse(event.data) as LeadsRunSnapshot;
      setSnapshot(next);
      if (next.status !== "running") finish();
    };
    events.addEventListener("missing", finish);
    return () => events.close();
  }, [run.id, router]);

  return snapshot;
}

/** The current time, ticking every second, for the elapsed time and the estimate. */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function SearchPlan({ progress }: { progress: LeadRunProgress }) {
  if (progress.steps.length === 0) return null;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-muted-foreground">Search plan</summary>
      <ol className="mt-2 space-y-1">
        {progress.steps.map((step, index) => {
          const done = progress.done.includes(index);
          return (
            <li key={index} className="flex items-center gap-2">
              {done ? <CheckIcon className="size-3.5 text-primary" aria-label="done" /> : <CircleIcon className="size-3.5 text-muted-foreground" aria-label="to do" />}
              <span className={done ? "text-muted-foreground line-through" : undefined}>{step}</span>
            </li>
          );
        })}
      </ol>
    </details>
  );
}

/** A running search's progress: a bar with the steps done and time left, what the agent is doing, and its plan. */
function RunProgress({ run }: { run: LeadsRunSummary }) {
  const snapshot = useRunSnapshot(run);
  const now = useNow();
  const startedAt = new Date(snapshot.startedAt);
  const progress = snapshot.progress;
  const estimate = progress ? estimateProgress(progress, startedAt, now) : null;
  const percent = estimate?.fraction == null ? null : Math.round(estimate.fraction * 100);

  return (
    <div className="space-y-3">
      <Progress
        value={percent}
        aria-label="Leads search progress"
        className="[&_[data-slot=progress-indicator][data-indeterminate]]:w-1/3 [&_[data-slot=progress-indicator][data-indeterminate]]:animate-pulse [&_[data-slot=progress-track]]:h-2"
      >
        <ProgressLabel>{estimate?.label ?? "Searching"}</ProgressLabel>
        <ProgressValue>
          {() =>
            estimate?.remainingMs != null
              ? `${formatDuration(estimate.remainingMs)} left`
              : percent != null
                ? `${percent}%`
                : ""
          }
        </ProgressValue>
      </Progress>
      <p aria-live="polite" className="text-sm">
        {progress?.current ?? "Starting the search…"}
      </p>
      <p className="text-sm text-muted-foreground tabular-nums">
        {formatElapsed(now.getTime() - startedAt.getTime())} elapsed
        {progress && ` · ${progress.searches} ${progress.searches === 1 ? "search" : "searches"} · ${progress.pagesRead} ${progress.pagesRead === 1 ? "page" : "pages"} read`}
      </p>
      {progress && <SearchPlan progress={progress} />}
    </div>
  );
}

function DroppedLeads({ dropped }: { dropped: DroppedLead[] }) {
  if (dropped.length === 0) return null;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-muted-foreground">
        {dropped.length} {dropped.length === 1 ? "lead" : "leads"} dropped
      </summary>
      <ul className="mt-2 space-y-1">
        {dropped.map((lead) => (
          <li key={`${lead.index}-${lead.label}`}>
            <span className="font-medium">{lead.label}</span>
            <span className="text-muted-foreground">: {lead.reasons.join("; ")}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Starts a leads search and shows the latest run: its live progress while it runs, else its outcome. */
export function LeadsRunPanel({ run }: { run: LeadsRunSummary | null }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [claudeCodeError, setClaudeCodeError] = useState<ClaudeCodeError | null>(null);
  const running = run?.status === "running";

  function start() {
    setError(null);
    setClaudeCodeError(null);
    startTransition(async () => {
      const result = await startLeadsRunAction();
      if (result.status === "error") setError(result.message);
      if (result.status === "claude-code") setClaudeCodeError(result.error);
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={start} disabled={pending || running}>
          {pending || running ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <SearchIcon data-icon="inline-start" />}
          {running ? "Searching…" : "Find leads"}
        </Button>
        <p className="text-sm text-muted-foreground">
          {!run && "No search has run yet."}
          {running && `Started ${formatTime(run.startedAt)}.`}
          {run?.status === "succeeded" &&
            `Last search ${formatTime(run.finishedAt ?? run.startedAt)}: ${run.leadsFound} ${run.leadsFound === 1 ? "lead" : "leads"} found, ${run.leadsAdded} new.`}
          {run?.status === "failed" && `Last search failed ${formatTime(run.finishedAt ?? run.startedAt)}.`}
        </p>
      </div>
      {running && <RunProgress key={run.id} run={run} />}
      {run?.status === "failed" && (
        <Alert variant="destructive">
          <AlertTitle>The leads search failed</AlertTitle>
          <AlertDescription>{run.error}</AlertDescription>
        </Alert>
      )}
      {claudeCodeError && <ClaudeCodeErrorAlert error={claudeCodeError} />}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {run && !running && <DroppedLeads dropped={run.droppedLeads} />}
    </div>
  );
}

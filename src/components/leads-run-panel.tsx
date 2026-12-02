"use client";

import { useEffect, useState, useTransition } from "react";
import { CheckIcon, CircleIcon, Loader2Icon, SearchIcon } from "lucide-react";
import { startLeadsRunAction } from "@/app/leads/actions";
import type { ClaudeCodeError } from "@/agent/claude-code-check";
import { ClaudeCodeErrorAlert } from "@/components/claude-code-error";
import { estimateProgress, foldProgress, type LeadRunProgress } from "@/leads/progress";
import type { DroppedLead } from "@/leads/schema";
import { CancelRunButton } from "@/components/cancel-run-button";
import { RerunButton } from "@/components/rerun-button"; // ask_user (#16)
import { RunQuestionsForm } from "@/components/run-questions-form"; // ask_user (#16)
import { pendingQuestions } from "@/runs/questions"; // ask_user (#16)
import { RefreshWhileActive } from "@/components/refresh-while-active";
import { statusFromEvents, useRunEvents } from "@/components/use-run-events";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Progress, ProgressLabel, ProgressValue } from "@/components/ui/progress";
import { isActiveStatus, type RunEvent } from "@/runs/types";
import type { RunSummary } from "@/runs/view";

/** The latest lead search run, as the page passes it: the run, with what it found. */
export type LeadsRunSummary = RunSummary & {
  leadsFound: number;
  leadsAdded: number;
  droppedLeads: DroppedLead[];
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
function RunProgress({ run, events }: { run: LeadsRunSummary; events: RunEvent[] }) {
  const now = useNow();
  const startedAtIso = events.find((event) => event.type === "status" && event.state === "running")?.at ?? run.startedAt;
  const startedAt = startedAtIso ? new Date(startedAtIso) : now;
  const progress = foldProgress(events);
  const estimate = estimateProgress(progress, startedAt, now);
  const percent = estimate.fraction === null ? null : Math.round(estimate.fraction * 100);

  return (
    <div className="space-y-3">
      <Progress
        value={percent}
        aria-label="Leads search progress"
        className="[&_[data-slot=progress-indicator][data-indeterminate]]:w-1/3 [&_[data-slot=progress-indicator][data-indeterminate]]:animate-pulse [&_[data-slot=progress-track]]:h-2"
      >
        <ProgressLabel>{estimate.label}</ProgressLabel>
        <ProgressValue>
          {() => (estimate.remainingMs !== null ? `${formatDuration(estimate.remainingMs)} left` : percent !== null ? `${percent}%` : "")}
        </ProgressValue>
      </Progress>
      <p aria-live="polite" className="text-sm">
        {progress.current ?? "Starting the search…"}
      </p>
      <p className="text-sm text-muted-foreground tabular-nums">
        {formatElapsed(now.getTime() - startedAt.getTime())} elapsed · {progress.searches} {progress.searches === 1 ? "search" : "searches"} ·{" "}
        {progress.pagesRead} {progress.pagesRead === 1 ? "page" : "pages"} read
      </p>
      <SearchPlan progress={progress} />
    </div>
  );
}

/** The latest search while it is running: follows its events, and offers to cancel it. */
function ActiveRun({ run, initialEvents }: { run: LeadsRunSummary; initialEvents: RunEvent[] }) {
  const events = useRunEvents(run.id, initialEvents, run.status);
  const status = statusFromEvents(events, run.status);
  if (!isActiveStatus(status)) return null;
  return (
    <div className="space-y-3">
      <RunProgress run={run} events={events} />
      {/* ask_user (#16): the agent's open questions, while the run waits for them */}
      {status === "waiting" && <RunQuestionsForm runId={run.id} questions={pendingQuestions(events)} />}
      <CancelRunButton runId={run.id} />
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

/** Starts a leads search and shows the latest run: its queue place or live progress while it is active, else its outcome. */
export function LeadsRunPanel({ run, events, limits }: { run: LeadsRunSummary | null; events: RunEvent[]; limits: string }) {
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
      {run && active && <ActiveRun key={run.id} run={run} initialEvents={events} />}
      {run?.status === "failed" && run.claudeCodeError && <ClaudeCodeErrorAlert error={run.claudeCodeError} />}
      {run?.status === "failed" && !run.claudeCodeError && (
        <Alert variant="destructive">
          <AlertTitle>The leads search failed</AlertTitle>
          <AlertDescription>{run.error}</AlertDescription>
        </Alert>
      )}
      {claudeCodeError && <ClaudeCodeErrorAlert error={claudeCodeError} />}
      {run && !active && !queued && <DroppedLeads dropped={run.droppedLeads} />}
    </div>
  );
}

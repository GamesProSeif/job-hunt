"use client";

import { useEffect, useState, type ReactNode } from "react";
import { CheckIcon, CircleIcon, ListChecksIcon, MessageCircleQuestionIcon } from "lucide-react";
import { CancelRunButton } from "@/components/cancel-run-button";
import { RunQuestionsForm } from "@/components/run-questions-form";
import { RunStatusBadge } from "@/components/run-status-badge";
import { statusFromEvents, useRunEvents } from "@/components/use-run-events";
import { Conversation, ConversationContent, ConversationEmptyState, ConversationScrollButton } from "@/components/ai-elements/conversation";
import { Loader } from "@/components/ai-elements/loader";
import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import { Reasoning, ReasoningContent, ReasoningTrigger } from "@/components/ai-elements/reasoning";
import { Task, TaskContent, TaskItem, TaskTrigger } from "@/components/ai-elements/task";
import { Tool, ToolContent, ToolHeader, ToolInput, ToolOutput } from "@/components/ai-elements/tool";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Progress, ProgressLabel, ProgressValue } from "@/components/ui/progress";
import { estimateProgress, foldProgress } from "@/leads/progress";
import type { DroppedLead } from "@/leads/schema";
import { pendingQuestions } from "@/runs/questions";
import { toDisplay, type DisplayItem, type DisplayPlan } from "@/runs/display";
import { isActiveStatus, isFinalStatus, type RunEvent, type RunStatus } from "@/runs/types";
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

/** The current time, ticking every second while `ticking`, for the elapsed time and the estimate. */
function useNow(ticking: boolean): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, [ticking]);
  return now;
}

/** A short label for a tool call: its name, and the query or page it is about. */
function toolTitle(name: string, input: unknown): string {
  const fields = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const detail = [fields.query, fields.url, fields.file_path, fields.command, fields.pattern].find((value): value is string => typeof value === "string");
  return detail ? `${name}: ${detail.length > 70 ? `${detail.slice(0, 69)}…` : detail}` : name;
}

function PlanTasks({ plan }: { plan: DisplayPlan }) {
  const done = plan.steps.filter((step) => step.done).length;
  return (
    <Task defaultOpen>
      <TaskTrigger title={`Search plan: ${done} of ${plan.steps.length} steps done`}>
        <ListChecksIcon className="size-4" />
        <span className="text-sm">
          Search plan: {done} of {plan.steps.length} steps done
        </span>
      </TaskTrigger>
      <TaskContent>
        {plan.steps.map((step, index) => (
          <TaskItem key={index} className="flex items-center gap-2">
            {step.done ? <CheckIcon className="size-3.5 shrink-0 text-primary" aria-label="done" /> : <CircleIcon className="size-3.5 shrink-0" aria-label="to do" />}
            <span className={step.done ? "line-through" : "text-foreground"}>{step.text}</span>
          </TaskItem>
        ))}
      </TaskContent>
    </Task>
  );
}

function DisplayEntry({ item, plan, streaming }: { item: DisplayItem; plan: DisplayPlan | null; streaming: boolean }) {
  switch (item.kind) {
    case "message":
      return (
        <Message from="assistant">
          <MessageContent>
            <MessageResponse>{item.text}</MessageResponse>
          </MessageContent>
        </Message>
      );
    case "reasoning":
      return (
        <Reasoning isStreaming={streaming} defaultOpen={streaming}>
          <ReasoningTrigger />
          <ReasoningContent>{item.text}</ReasoningContent>
        </Reasoning>
      );
    case "tool":
      return (
        <Tool>
          <ToolHeader title={toolTitle(item.name, item.input)} state={item.state} />
          <ToolContent>
            {item.input !== null && item.input !== undefined && <ToolInput input={item.input} />}
            <ToolOutput output={item.output} truncated={item.truncated} isError={item.state === "error"} />
          </ToolContent>
        </Tool>
      );
    case "plan":
      return plan ? <PlanTasks plan={plan} /> : null;
    case "question":
      return (
        <div className="space-y-2">
          <Message from="assistant">
            <MessageContent>
              <p className="flex items-center gap-2 font-medium">
                <MessageCircleQuestionIcon className="size-4 text-primary" />
                {item.text}
              </p>
              {item.options.length > 0 && <p className="text-muted-foreground">Options: {item.options.join(", ")}</p>}
              {item.answer === null && <p className="text-muted-foreground">No answer yet.</p>}
            </MessageContent>
          </Message>
          {item.answer !== null && (
            <Message from="user">
              <MessageContent>
                <MessageResponse>{item.answer}</MessageResponse>
              </MessageContent>
            </Message>
          )}
        </div>
      );
    case "answer":
      return (
        <Message from="user">
          <MessageContent>
            <MessageResponse>{item.text}</MessageResponse>
          </MessageContent>
        </Message>
      );
    case "status":
      return (
        <p className="text-center text-xs text-muted-foreground">
          {item.state}
          {item.message ? `: ${item.message}` : ""}
        </p>
      );
  }
}

/** What the agent said and did, as a conversation that follows the newest entry. */
function Transcript({ events, status }: { events: RunEvent[]; status: RunStatus }) {
  const finished = isFinalStatus(status);
  const { items, plan } = toDisplay(events, { finished });
  const lastReasoning = items.findLastIndex((item) => item.kind === "reasoning");
  return (
    <Conversation className="h-96 rounded-lg border">
      <ConversationContent className="gap-4">
        {items.length === 0 ? (
          <ConversationEmptyState title={finished ? "Nothing was recorded" : "Starting the search…"} description="">
            {!finished && <Loader />}
          </ConversationEmptyState>
        ) : (
          items.map((item, index) => (
            <DisplayEntry key={item.key} item={item} plan={plan} streaming={status === "running" && index === lastReasoning && index === items.length - 1} />
          ))
        )}
      </ConversationContent>
      <ConversationScrollButton />
    </Conversation>
  );
}

/** A running search's progress: a bar with the steps done and time left, what the agent is doing, and its counts. */
function ProgressSummary({ run, events, startedAt, now }: { run: LeadsRunSummary; events: RunEvent[]; startedAt: Date; now: Date }) {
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
      <p aria-live="polite" className="flex items-center gap-2 text-sm">
        {run.status === "running" && <Loader size={14} />}
        {progress.current ?? "Starting the search…"}
      </p>
    </div>
  );
}

function Counts({ events, elapsedMs }: { events: RunEvent[]; elapsedMs: number | null }) {
  const { searches, pagesRead } = foldProgress(events);
  return (
    <p className="text-sm text-muted-foreground tabular-nums">
      {elapsedMs !== null && `${formatElapsed(elapsedMs)} elapsed · `}
      {searches} {searches === 1 ? "search" : "searches"} · {pagesRead} {pagesRead === 1 ? "page" : "pages"} read
    </p>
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

/** The outcome of a run that is over, in words. */
function outcomeOf(run: LeadsRunSummary, status: RunStatus): string | null {
  const when = formatTime(run.finishedAt ?? run.createdAt);
  switch (status) {
    case "succeeded":
      return `Finished ${when}: ${run.leadsFound} ${run.leadsFound === 1 ? "lead" : "leads"} found, ${run.leadsAdded} new.`;
    case "failed":
      return `Failed ${when}.`;
    case "cancelled":
      return `Cancelled ${when}.`;
    case "interrupted":
      return `Interrupted ${when}: the app closed before it finished.`;
    default:
      return null;
  }
}

/**
 * A lead search run, from its events: status, progress and estimate while it works, the plan as tasks, what the agent said
 * and did as a conversation (text, reasoning, tool calls with their results), and for a finished run its counts, dropped
 * leads and error. Follows the live event stream while the run is active; a finished run renders from the stored events.
 * While the run waits for an answer, the shared question form (or `questionSlot`, if given) is shown under the conversation.
 */
export function LeadSearchPanel({ run, events: initialEvents, questionSlot }: { run: LeadsRunSummary; events: RunEvent[]; questionSlot?: ReactNode }) {
  const events = useRunEvents(run.id, initialEvents, run.status);
  const status = statusFromEvents(events, run.status);
  const active = isActiveStatus(status);
  const now = useNow(active);
  const startedAtIso = events.find((event) => event.type === "status" && event.state === "running")?.at ?? run.startedAt;
  const startedAt = startedAtIso ? new Date(startedAtIso) : null;
  const outcome = outcomeOf(run, status);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <RunStatusBadge status={status} />
        {active && <CancelRunButton runId={run.id} />}
        {outcome && <p className="text-sm text-muted-foreground">{outcome}</p>}
      </div>
      {active && <ProgressSummary run={{ ...run, status }} events={events} startedAt={startedAt ?? now} now={now} />}
      <Counts events={events} elapsedMs={active && startedAt ? now.getTime() - startedAt.getTime() : null} />
      <Transcript events={events} status={status} />
      {status === "waiting" && (
        <div className="space-y-2" data-slot="run-question-slot">
          {questionSlot ?? <RunQuestionsForm runId={run.id} questions={pendingQuestions(events)} />}
        </div>
      )}
      {status === "failed" && !run.claudeCodeError && (
        <Alert variant="destructive">
          <AlertTitle>The leads search failed</AlertTitle>
          <AlertDescription>{run.error}</AlertDescription>
        </Alert>
      )}
      {!active && <DroppedLeads dropped={run.droppedLeads} />}
    </div>
  );
}

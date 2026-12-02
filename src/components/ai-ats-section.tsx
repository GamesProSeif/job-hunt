"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckIcon, Loader2Icon, SparklesIcon, XIcon } from "lucide-react";
import { startAiAtsCheckAction } from "@/app/applications/ai-ats-actions";
import type { ClaudeCodeError } from "@/agent/claude-code-check";
import { Loader } from "@/components/ai-elements/loader";
import { CancelRunButton } from "@/components/cancel-run-button";
import { ClaudeCodeErrorAlert } from "@/components/claude-code-error";
import { RefreshWhileActive } from "@/components/refresh-while-active";
import { RerunButton } from "@/components/rerun-button";
import { RunStatusBadge } from "@/components/run-status-badge";
import { RunTranscript } from "@/components/run-transcript";
import { announceRunsChanged } from "@/components/runs-changed";
import { statusFromEvents, useRunEvents } from "@/components/use-run-events";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { isActiveStatus, isFinalStatus, type RunEvent } from "@/runs/types";
import type { RunSummary } from "@/runs/view";
import type { AiAtsStaleness } from "@/tailoring/ai-ats";
import type { AiAtsResult } from "@/tailoring/ai-ats-schema";

/** The latest AI ATS check, as the page passes it. */
export type AiAtsCheckView = AiAtsResult & { id: number; cvVersionId: number; createdAt: string };

const STALE_MESSAGES: Record<AiAtsStaleness, (check: AiAtsCheckView) => string> = {
  "other-version": (check) => `Stale: the application uses a different CV version now (this check read version ${check.cvVersionId}). Run it again.`,
  edited: () => "Stale: the CV version was edited after this check. Run it again.",
};

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function CheckResult({ check, stale }: { check: AiAtsCheckView; stale: AiAtsStaleness | null }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="tabular-nums" aria-label={`Score ${check.score} out of 100`}>
          <span className="text-3xl font-semibold">{check.score}</span>
          <span className="text-muted-foreground"> / 100</span>
        </p>
        <span className="text-sm text-muted-foreground">Checked {formatTime(check.createdAt)}</span>
        {stale && <Badge variant="destructive">Stale</Badge>}
      </div>
      {stale && (
        <Alert>
          <AlertTitle>This check is out of date</AlertTitle>
          <AlertDescription>{STALE_MESSAGES[stale](check)}</AlertDescription>
        </Alert>
      )}
      <div className="grid gap-6 sm:grid-cols-2">
        <section className="space-y-2">
          <h3 className="text-sm font-medium">Matched ({check.matched.length})</h3>
          <ul className="space-y-2 text-sm">
            {check.matched.map((item, i) => (
              <li key={i} className="flex gap-2">
                <CheckIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span>
                  {item.requirement}
                  <span className="block text-muted-foreground">{item.evidence}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
        <section className="space-y-2">
          <h3 className="text-sm font-medium">Missing ({check.missing.length})</h3>
          <ul className="space-y-2 text-sm">
            {check.missing.map((item, i) => (
              <li key={i} className="flex gap-2">
                <XIcon className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
                <span>
                  {item.requirement}
                  {item.note && <span className="block text-muted-foreground">{item.note}</span>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

/** A check run's progress: its status, the agent's conversation while it works, and its error when it failed. */
function RunProgress({ run, events }: { run: RunSummary; events: RunEvent[] }) {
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
            Reading the CV against the job description…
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
      {status !== "queued" && <RunTranscript events={live} status={status} startingLabel="Starting the check…" className="h-64" />}
      {status === "failed" && !run.claudeCodeError && (
        <Alert variant="destructive">
          <AlertTitle>The AI ATS check failed</AlertTitle>
          <AlertDescription className="whitespace-pre-wrap">{run.error}</AlertDescription>
        </Alert>
      )}
      {status === "failed" && run.claudeCodeError && <ClaudeCodeErrorAlert error={run.claudeCodeError} />}
    </div>
  );
}

/**
 * The application page's AI ATS check: the latest check (score, matched with evidence, missing with notes, marked stale
 * when it no longer describes the application's CV), the button that starts one, and the run's progress inline. While a
 * check for the application is queued, running or waiting, the button links to that run; when there is nothing to check
 * against it is disabled with `blocker` as the reason. `run` is the active run, or the latest one when it did not succeed.
 */
export function AiAtsSection({
  applicationId,
  blocker,
  check,
  stale,
  run,
  events,
}: {
  applicationId: number;
  /** Why a check cannot start, or null. */
  blocker: string | null;
  check: AiAtsCheckView | null;
  stale: AiAtsStaleness | null;
  run: RunSummary | null;
  events: RunEvent[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [claudeCodeError, setClaudeCodeError] = useState<ClaudeCodeError | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const active = run !== null && (run.status === "queued" || isActiveStatus(run.status));
  const retry = run !== null && isFinalStatus(run.status) && run.status !== "succeeded";

  function start() {
    setClaudeCodeError(null);
    setMessage(null);
    startTransition(async () => {
      const result = await startAiAtsCheckAction(applicationId);
      if (result.status === "claude-code") setClaudeCodeError(result.error);
      else if (result.status === "blocked") setMessage(result.reason === "not-found" ? "This application no longer exists." : blocker);
      else announceRunsChanged();
      if (result.status === "already-active") router.refresh();
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>AI ATS check</CardTitle>
        <CardDescription>
          Claude reads the job description against the text an ATS extracts from this application&apos;s CV version and scores how well it
          covers the requirements, weighing must-haves above nice-to-haves.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <RefreshWhileActive active={run?.status === "queued"} />
        <div className="flex flex-wrap items-center gap-3">
          {active ? (
            <Link href={`/runs#run-${run.id}`} className={cn(buttonVariants({ variant: "outline" }))}>
              <Loader2Icon data-icon="inline-start" className="animate-spin" />
              {run.status === "queued" ? "Queued: view run" : "Running: view run"}
            </Link>
          ) : (
            <Button onClick={start} disabled={pending || blocker !== null}>
              {pending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <SparklesIcon data-icon="inline-start" />}
              {retry ? "Run again" : check ? "Run AI ATS check again" : "Run AI ATS check"}
            </Button>
          )}
          {blocker && !active && <p className="text-sm text-muted-foreground">{blocker}</p>}
          {message && <p className="text-sm text-destructive">{message}</p>}
        </div>
        {claudeCodeError && <ClaudeCodeErrorAlert error={claudeCodeError} />}
        {run && <RunProgress key={run.id} run={run} events={events} />}
        {check ? <CheckResult check={check} stale={stale} /> : !run && <p className="text-sm text-muted-foreground">No AI ATS check yet.</p>}
      </CardContent>
    </Card>
  );
}

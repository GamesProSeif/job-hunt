"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2Icon, ScissorsIcon } from "lucide-react";
import { startTailorCvAction } from "@/app/applications/tailor-cv-actions";
import type { ClaudeCodeError } from "@/agent/claude-code-check";
import { useConfirm } from "@/components/confirm-dialog";
import { ClaudeCodeErrorAlert } from "@/components/claude-code-error";
import { RefreshWhileActive } from "@/components/refresh-while-active";
import { RunProgress, type RunProgressLabels } from "@/components/run-progress";
import { announceRunsChanged } from "@/components/runs-changed";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { isActiveStatus, isFinalStatus, type RunEvent } from "@/runs/types";
import type { RunSummary } from "@/runs/view";
import type { TailorCvResult } from "@/tailoring/tailor-cv";

const RUN_LABELS: RunProgressLabels = {
  working: "Tailoring the CV…",
  starting: "Starting the tailoring run…",
  failed: "The tailoring run failed",
};

/** The version the run saved, the one it replaced, and whether the AI ATS check on it started. */
function Outcome({ result }: { result: TailorCvResult }) {
  return (
    <div className="space-y-1 text-sm">
      <p>
        Saved <Link href={`/cv/${result.versionId}`} className="underline">CV version {result.versionId}</Link> and linked it to this application
        {result.replacedVersionId !== null && <>, replacing version {result.replacedVersionId}</>}.
      </p>
      {result.aiAtsCheck.status === "started" ? (
        <p className="text-muted-foreground">The AI ATS check on it has started.</p>
      ) : (
        <p className="text-destructive">The AI ATS check did not start: {result.aiAtsCheck.reason}</p>
      )}
    </div>
  );
}

/**
 * The application page's Tailor CV: the button that starts a tailoring run, and the run's progress inline (the agent's
 * conversation, its questions, cancel, restart). While a run for the application is queued, running or waiting the
 * button links to it; when there is nothing to tailor from it is disabled with `blocker` as the reason. When the
 * application already has a CV version the user confirms first, since the run replaces it. `run` is the active run, or
 * the latest one; `result` is the latest run's result when it succeeded.
 */
export function TailorCvSection({
  applicationId,
  blocker,
  replaces,
  run,
  events,
  result,
}: {
  applicationId: number;
  /** Why a run cannot start, or null. */
  blocker: string | null;
  /** The CV version the application uses now, which a run replaces. */
  replaces: { id: number; name: string } | null;
  run: RunSummary | null;
  events: RunEvent[];
  result: TailorCvResult | null;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [pending, startTransition] = useTransition();
  const [claudeCodeError, setClaudeCodeError] = useState<ClaudeCodeError | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const active = run !== null && (run.status === "queued" || isActiveStatus(run.status));
  const retry = run !== null && isFinalStatus(run.status) && run.status !== "succeeded";

  async function start() {
    if (
      replaces &&
      !(await confirm({
        title: "Replace the CV version?",
        description: `This replaces the CV version this application uses now, "${replaces.name}" (version ${replaces.id}). It may be the CV you sent.`,
        confirmLabel: "Tailor a new CV",
      }))
    )
      return;
    setClaudeCodeError(null);
    setMessage(null);
    startTransition(async () => {
      const started = await startTailorCvAction(applicationId);
      if (started.status === "claude-code") setClaudeCodeError(started.error);
      else if (started.status === "blocked") setMessage(started.reason === "not-found" ? "This application no longer exists." : blocker);
      else announceRunsChanged();
      if (started.status === "already-active") router.refresh();
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Tailor CV</CardTitle>
        <CardDescription>
          Claude cuts your master profile down to a CV for this job description: it asks what it needs to know once, drafts, checks the
          draft and saves it as this application&apos;s CV version, then runs the AI ATS check on it. It only selects, reorders and rewords what
          your master profile and your answers say.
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
              {pending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <ScissorsIcon data-icon="inline-start" />}
              {retry ? "Run again" : "Tailor CV"}
            </Button>
          )}
          {blocker && !active && <p className="text-sm text-muted-foreground">{blocker}</p>}
          {message && <p className="text-sm text-destructive">{message}</p>}
        </div>
        {claudeCodeError && <ClaudeCodeErrorAlert error={claudeCodeError} />}
        {run && run.status !== "succeeded" && <RunProgress key={run.id} run={run} events={events} labels={RUN_LABELS} />}
        {run?.status === "succeeded" && result && <Outcome result={result} />}
      </CardContent>
    </Card>
  );
}

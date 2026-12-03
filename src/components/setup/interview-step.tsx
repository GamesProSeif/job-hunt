"use client";

import { RefreshWhileActive } from "@/components/refresh-while-active";
import { RerunButton } from "@/components/rerun-button";
import { RunProgress, type RunProgressLabels } from "@/components/run-progress";
import { NextButton } from "@/components/setup/step-nav";
import { isActiveStatus, type RunEvent } from "@/runs/types";
import type { RunSummary } from "@/runs/view";

const RUN_LABELS: RunProgressLabels = {
  working: "Reading your CV…",
  starting: "Starting the setup extraction run…",
  failed: "The setup extraction run failed",
};

/**
 * Step 3: Gap interview. This is the setup extraction run while it waits for the user's answers, shown with the shared
 * run progress and question form. When the run fails, is cancelled or is interrupted, the master profile is as it was
 * and the step offers to restart it or continue without it.
 */
export function InterviewStep({ run, events, standalone }: { run: RunSummary | null; events: RunEvent[]; standalone: boolean }) {
  if (!run) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">There is no import to ask about: you skipped it, or have not imported anything yet. Go on to review your master profile.</p>
        <NextButton step="interview" standalone={standalone} />
      </div>
    );
  }
  const active = run.status === "queued" || isActiveStatus(run.status);
  const succeeded = run.status === "succeeded";
  const stopped = !active && !succeeded;
  return (
    <div className="space-y-4">
      <RefreshWhileActive active={run.status === "queued"} />
      <p className="text-sm text-muted-foreground">
        Claude reads your CV, then asks everything it is missing in one go: dates, numbers, tools, projects, and anything that disagrees with what your master
        profile already holds. Leave a question blank to skip it. Nothing is saved to your master profile until Claude is done.
      </p>
      <RunProgress key={run.id} run={run} events={events} labels={RUN_LABELS} />
      {succeeded && <p className="text-sm">Your master profile is updated. Review it next.</p>}
      <div className="flex flex-wrap items-center gap-3">
        {succeeded && <NextButton step="interview" standalone={standalone} />}
        {stopped && (
          <>
            {run.status !== "interrupted" && <RerunButton runId={run.id} mode="run-again" size="default" />}
            <NextButton step="interview" standalone={standalone} variant="outline" label={standalone ? "Done without it" : "Continue without it"} />
            <span className="text-sm text-muted-foreground">Your master profile has not changed.</span>
          </>
        )}
      </div>
    </div>
  );
}

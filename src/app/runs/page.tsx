import { Fragment, Suspense } from "react";
import { connection } from "next/server";
import { getDb } from "@/db/client";
import { ClaudeCodeErrorAlert } from "@/components/claude-code-error";
import { CancelRunButton } from "@/components/cancel-run-button";
import { LoadingBlock } from "@/components/loading-block";
import { RefreshWhileActive } from "@/components/refresh-while-active";
import { RunStatusBadge } from "@/components/run-status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { runKinds } from "@/runs/kinds";
import { describeRunUsage, queuePositions, runUsage } from "@/runs/queue";
import { getScheduler } from "@/runs/runner";
import { listRuns } from "@/runs/store";
import { isActiveStatus, isFinalStatus } from "@/runs/types";
import { toRunSummary } from "@/runs/view";

function formatTime(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "";
}

async function Runs() {
  await connection();
  getScheduler(); // Interrupts runs the last process left active, before they are listed.
  const db = getDb();
  const runs = listRuns(db);
  const positions = queuePositions(runs);
  const usage = runUsage(runs, runKinds);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Agent runs</CardTitle>
        <CardDescription>
          Limits: {describeRunUsage(usage)}. A run that would exceed a limit waits in the queue and starts when a slot frees; closing the app
          interrupts queued and running runs.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <RefreshWhileActive active={runs.some((run) => !isFinalStatus(run.status))} />
        {runs.length === 0 ? (
          <p className="text-muted-foreground">No runs yet. Start a lead search from the Leads page.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-3">Run</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="max-md:hidden">Started</TableHead>
                <TableHead className="max-lg:hidden">Finished</TableHead>
                <TableHead className="max-lg:hidden">Error</TableHead>
                <TableHead className="text-right" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {runs.map((run) => {
                const summary = toRunSummary(run, positions);
                return (
                  <Fragment key={run.id}>
                  <TableRow>
                    <TableCell className="pl-3">
                      <span className="font-medium">{runKinds.get(run.kind)?.label ?? run.kind}</span>
                      <span className="text-muted-foreground"> #{run.id}</span>
                    </TableCell>
                    <TableCell>
                      <span className="inline-flex items-center gap-2">
                        <RunStatusBadge status={run.status} />
                        {summary.queuePosition !== null && <span className="text-sm text-muted-foreground">position {summary.queuePosition}</span>}
                      </span>
                    </TableCell>
                    <TableCell className="max-md:hidden">{formatTime(summary.startedAt)}</TableCell>
                    <TableCell className="max-lg:hidden">{formatTime(summary.finishedAt)}</TableCell>
                    <TableCell className="max-w-xs truncate text-muted-foreground max-lg:hidden" title={run.error ?? undefined}>
                      {run.error}
                    </TableCell>
                    <TableCell className="text-right">
                      {(run.status === "queued" || isActiveStatus(run.status)) && <CancelRunButton runId={run.id} />}
                    </TableCell>
                  </TableRow>
                  {summary.claudeCodeError && (
                    <TableRow>
                      <TableCell colSpan={6} className="whitespace-normal pl-3">
                        <ClaudeCodeErrorAlert error={summary.claudeCodeError} />
                      </TableCell>
                    </TableRow>
                  )}
                  </Fragment>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

export default function RunsPage() {
  return (
    <main className="space-y-4">
      <h1 className="text-2xl font-semibold">Runs</h1>
      <Suspense fallback={<LoadingBlock />}>
        <Runs />
      </Suspense>
    </main>
  );
}

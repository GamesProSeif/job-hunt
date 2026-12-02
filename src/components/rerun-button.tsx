"use client";

import { useState, useTransition } from "react";
import { RefreshCwIcon, RotateCcwIcon } from "lucide-react";
import { restartRunAction, runAgainAction } from "@/app/runs/actions";
import { announceRunsChanged } from "@/components/runs-changed";
import { Button } from "@/components/ui/button";

/**
 * Restart (an interrupted run: a new attempt that keeps the answers already given) or Run again (a failed or cancelled
 * run: a new run with no answers). Either goes through the queue.
 */
export function RerunButton({ runId, mode, size = "sm" }: { runId: number; mode: "restart" | "run-again"; size?: "sm" | "default" }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const restart = mode === "restart";

  function rerun() {
    setError(null);
    startTransition(async () => {
      const result = await (restart ? restartRunAction(runId) : runAgainAction(runId));
      if (result.status === "error") setError(result.message);
      else announceRunsChanged();
    });
  }

  return (
    <span className="inline-flex items-center gap-2">
      <Button variant="outline" size={size} onClick={rerun} disabled={pending}>
        {restart ? <RotateCcwIcon data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
        {restart ? "Restart" : "Run again"}
      </Button>
      {error && <span className="text-sm text-destructive">{error}</span>}
    </span>
  );
}

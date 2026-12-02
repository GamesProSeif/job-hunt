"use client";

import { useState, useTransition } from "react";
import { XIcon } from "lucide-react";
import { cancelRunAction } from "@/app/runs/actions";
import { announceRunsChanged } from "@/components/runs-changed";
import { Button } from "@/components/ui/button";

/** Cancels a queued, running or waiting run; a running agent is aborted. */
export function CancelRunButton({ runId, size = "sm" }: { runId: number; size?: "sm" | "default" }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function cancel() {
    setError(null);
    startTransition(async () => {
      const result = await cancelRunAction(runId);
      if (result.status === "error") setError(result.message);
      announceRunsChanged();
    });
  }

  return (
    <span className="inline-flex items-center gap-2">
      <Button variant="outline" size={size} onClick={cancel} disabled={pending}>
        <XIcon data-icon="inline-start" />
        Cancel
      </Button>
      {error && <span className="text-sm text-destructive">{error}</span>}
    </span>
  );
}

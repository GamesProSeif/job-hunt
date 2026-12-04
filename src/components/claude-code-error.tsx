"use client";

import { useState, useTransition } from "react";
import { Loader2Icon } from "lucide-react";
import { recheckClaudeCodeAction } from "@/app/agent-actions";
import type { ClaudeCodeError } from "@/agent/claude-code-check";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { CopyableCode } from "@/components/copyable-code";

/**
 * Says what is wrong with the user's Claude Code and how to fix it, with a Check again button. When the check passes
 * the alert goes away (and `onResolved` is called); when it still fails, the alert shows the new problem.
 */
export function ClaudeCodeErrorAlert({ error, onResolved }: { error: ClaudeCodeError; onResolved?: () => void }) {
  const [current, setCurrent] = useState<ClaudeCodeError | null>(error);
  const [pending, startTransition] = useTransition();

  function recheck() {
    startTransition(async () => {
      const next = await recheckClaudeCodeAction();
      setCurrent(next);
      if (!next) onResolved?.();
    });
  }

  if (!current) return <p className="text-sm text-muted-foreground">Claude Code is ready. You can start the run again.</p>;
  return (
    <Alert variant="destructive">
      <AlertTitle>{current.kind === "missing" ? "Claude Code is not installed" : "Claude Code needs updating"}</AlertTitle>
      <AlertDescription className="space-y-2">
        <p>{current.message}</p>
        <CopyableCode code={current.kind === "missing" ? current.installCommand : "claude update"} className="text-foreground" />
        <Button type="button" size="sm" variant="secondary" onClick={recheck} disabled={pending}>
          {pending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
          Check again
        </Button>
      </AlertDescription>
    </Alert>
  );
}

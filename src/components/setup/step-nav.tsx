"use client";

import { useState, useTransition } from "react";
import { Loader2Icon } from "lucide-react";
import { completeStepAction } from "@/app/setup/actions";
import { Button } from "@/components/ui/button";
import type { SetupStep } from "@/setup/setup-state";

/**
 * The Next button of a step (Done when the step was opened on its own): records the step as done and goes on, unless the
 * step refuses and says why. `label` replaces the text, as "Continue without it" does on the gap interview.
 */
export function NextButton({
  step,
  standalone,
  label,
  variant = "default",
  disabled,
  title,
}: {
  step: SetupStep;
  standalone: boolean;
  label?: string;
  variant?: "default" | "outline" | "ghost";
  disabled?: boolean;
  title?: string;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function next() {
    setError(null);
    startTransition(async () => {
      // Goes on by redirecting; it only returns to refuse.
      const refused = await completeStepAction(step, standalone);
      setError(refused.message);
    });
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-3">
      <Button type="button" variant={variant} onClick={next} disabled={disabled || pending} title={title}>
        {pending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
        {label ?? (standalone ? "Done" : "Next")}
      </Button>
      {error && <span className="text-sm text-destructive">{error}</span>}
    </span>
  );
}

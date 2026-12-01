"use client";

import { useActionState } from "react";
import { setWeeklyTargetAction, type WeeklyTargetFormState } from "@/app/dashboard/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MAX_WEEKLY_TARGET } from "@/stats/weekly-target";

/** Sets how many applications a week the user aims for: the target line on the weekly chart. */
export function WeeklyTargetForm({ target }: { target: number }) {
  const [state, formAction, pending] = useActionState<WeeklyTargetFormState, FormData>(setWeeklyTargetAction, { status: "idle" });
  const error = state.status === "error" ? state.message : undefined;

  return (
    <form action={formAction} className="flex flex-wrap items-end gap-2">
      <div className="grid gap-1.5">
        <Label htmlFor="weekly-target">Weekly target</Label>
        <Input
          id="weekly-target"
          name="weeklyTarget"
          type="number"
          min={1}
          max={MAX_WEEKLY_TARGET}
          step={1}
          required
          // Keyed so the field shows the saved target after a save, and what was typed after an error.
          key={state.status === "error" ? `error-${state.submitted}` : `target-${target}`}
          defaultValue={state.status === "error" ? state.submitted : target}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "weekly-target-error" : undefined}
          className="w-24"
        />
      </div>
      <Button type="submit" variant="secondary" disabled={pending}>
        Save
      </Button>
      <p aria-live="polite" className="basis-full text-sm text-muted-foreground empty:hidden">
        {state.status === "saved" && !pending ? "Saved." : ""}
      </p>
      {error && (
        <p id="weekly-target-error" className="basis-full text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}

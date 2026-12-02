"use client";

import { useActionState } from "react";
import { setTaskModelsAction, type TaskModelsFormState } from "@/app/settings/actions";
import { MODEL_OPTIONS, TASKS, type ModelId, type TaskId } from "@/agent/task-models";
import { SelectField } from "@/components/select-field";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

/** Sets the Claude model each task uses. */
export function TaskModelsForm({ models }: { models: Record<TaskId, ModelId> }) {
  const [state, formAction, pending] = useActionState<TaskModelsFormState, FormData>(setTaskModelsAction, { status: "idle" });

  return (
    <form action={formAction} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        {TASKS.map((task) => (
          <div key={task.id} className="grid gap-1.5">
            <Label htmlFor={`model-${task.id}`}>{task.label}</Label>
            <SelectField
              id={`model-${task.id}`}
              name={task.id}
              options={MODEL_OPTIONS}
              // Keyed so the select shows the saved model after a save.
              key={models[task.id]}
              defaultValue={models[task.id]}
              className="w-40"
            />
          </div>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
        <p aria-live="polite" className="text-sm text-muted-foreground empty:hidden">
          {state.status === "saved" && !pending ? "Saved." : ""}
        </p>
        {state.status === "error" && <p className="text-sm text-destructive">{state.message}</p>}
      </div>
    </form>
  );
}

"use client";

import { useActionState } from "react";
import { updateCvVersionDetailsAction, type DetailsFormState } from "@/app/cv/actions";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Props = { versionId: number; name: string; targetRole: string | null };

/** Edits a version's name and target role. */
export function VersionDetailsForm({ versionId, name, targetRole }: Props) {
  const [state, action, pending] = useActionState<DetailsFormState, FormData>(updateCvVersionDetailsAction, { status: "idle" });
  // React resets the form after each submit; after a failed save, reset it to what the user typed.
  const values = state.status === "error" ? state.submitted : { name, targetRole: targetRole ?? "" };

  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="id" value={versionId} />
      <div className="grid gap-1.5">
        <Label htmlFor="version-name">Name</Label>
        <Input id="version-name" name="name" defaultValue={values.name} required className="w-64" />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="version-target-role">Target role</Label>
        <Input id="version-target-role" name="targetRole" defaultValue={values.targetRole} placeholder="e.g. AI Engineer" className="w-64" />
      </div>
      <Button type="submit" variant="secondary" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </Button>
      <p aria-live="polite" className="text-sm text-muted-foreground">
        {state.status === "saved" && !pending ? "Saved." : ""}
      </p>
      {state.status === "error" && (
        <Alert variant="destructive" className="basis-full">
          <AlertTitle>Not saved</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
    </form>
  );
}

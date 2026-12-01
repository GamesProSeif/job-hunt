"use client";

import { useFormStatus } from "react-dom";
import { FilePlusIcon } from "lucide-react";
import { createCvVersionFromMasterProfileAction } from "@/app/profile/actions";
import { Button } from "@/components/ui/button";

function SubmitButton({ disabled }: { disabled?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="outline" size="sm" disabled={disabled || pending}>
      <FilePlusIcon data-icon="inline-start" />
      {pending ? "Creating…" : "New CV version from profile"}
    </Button>
  );
}

/** Copies the master profile into a new CV version and opens it, to rename and cut down. */
export function CreateFromProfileButton({ disabled, title }: { disabled?: boolean; title?: string }) {
  return (
    <form action={createCvVersionFromMasterProfileAction} title={title}>
      <SubmitButton disabled={disabled} />
    </form>
  );
}

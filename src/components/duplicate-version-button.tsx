"use client";

import { useFormStatus } from "react-dom";
import { CopyIcon } from "lucide-react";
import { duplicateCvVersionAction } from "@/app/cv/actions";
import { Button } from "@/components/ui/button";

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="outline" size="sm" disabled={pending}>
      <CopyIcon data-icon="inline-start" />
      {pending ? "Duplicating…" : "Duplicate"}
    </Button>
  );
}

/** Copies the version into a new one (recording it as the parent) and opens the copy. */
export function DuplicateVersionButton({ versionId }: { versionId: number }) {
  return (
    <form action={duplicateCvVersionAction}>
      <input type="hidden" name="id" value={versionId} />
      <SubmitButton />
    </form>
  );
}

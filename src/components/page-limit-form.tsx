"use client";

import { useActionState } from "react";
import { setPageLimitAction, type PageLimitFormState } from "@/app/settings/actions";
import { SelectField } from "@/components/select-field";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { PAGE_LIMITS, pagesLabel, type PageLimit } from "@/cv/page-limit";

const OPTIONS = PAGE_LIMITS.map((limit) => ({ value: String(limit), label: pagesLabel(limit) }));

/** Sets the most pages a CV version may run to. */
export function PageLimitForm({ pageLimit }: { pageLimit: PageLimit }) {
  const [state, formAction, pending] = useActionState<PageLimitFormState, FormData>(setPageLimitAction, { status: "idle" });
  const error = state.status === "error" ? state.message : undefined;

  return (
    <form action={formAction} className="flex flex-wrap items-end gap-2">
      <div className="grid gap-1.5">
        <Label htmlFor="page-limit">Page limit</Label>
        <SelectField
          id="page-limit"
          name="pageLimit"
          options={OPTIONS}
          // Keyed so the select shows the saved limit after a save.
          key={pageLimit}
          defaultValue={String(pageLimit)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "page-limit-error" : undefined}
          className="w-32"
        />
      </div>
      <Button type="submit" variant="secondary" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </Button>
      <p aria-live="polite" className="basis-full text-sm text-muted-foreground empty:hidden">
        {state.status === "saved" && !pending ? "Saved." : ""}
      </p>
      {error && (
        <p id="page-limit-error" className="basis-full text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}

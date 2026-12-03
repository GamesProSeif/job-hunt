"use client";

import { useState, useTransition } from "react";
import { completeStepAction } from "@/app/setup/actions";
import type { PreferencesFormValues } from "@/app/leads/preferences-form";
import { SearchPreferencesForm } from "@/components/search-preferences-form";
import { Alert, AlertDescription } from "@/components/ui/alert";

/** Step 5: Job targets. The search preferences form as it is on the Leads page; saving it is Next. */
export function TargetsStep({ initial, cvVersions, standalone }: { initial: PreferencesFormValues; cvVersions: { id: number; name: string }[]; standalone: boolean }) {
  const [, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">What Claude searches for when it looks for leads: at least one target role and one place you want to work.</p>
      <SearchPreferencesForm
        initial={initial}
        cvVersions={cvVersions}
        submitLabel={standalone ? "Save" : "Save and go on"}
        onSaved={() =>
          startTransition(async () => {
            // Goes on by redirecting; it only returns to refuse.
            const refused = await completeStepAction("targets", standalone);
            setError(refused.message);
          })
        }
      />
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}

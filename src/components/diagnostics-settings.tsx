"use client";

import { useState, useTransition } from "react";
import { diagnosticsAction, openLogsFolderAction } from "@/app/settings/diagnostics-actions";
import { Button } from "@/components/ui/button";

/** Copy diagnostics (redacted, to the clipboard) and Open logs folder (or its path, in a browser). */
export function DiagnosticsSettings() {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  function copy() {
    startTransition(async () => {
      const text = await diagnosticsAction();
      try {
        await navigator.clipboard.writeText(text);
        setMessage("Diagnostics copied. Paste them wherever you are asking for help.");
      } catch {
        setMessage("The clipboard could not be written to. Try again with this window in front.");
      }
    });
  }

  function openLogs() {
    startTransition(async () => {
      const result = await openLogsFolderAction();
      setMessage(result.opened ? null : `The logs are in ${result.path}`);
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={copy} disabled={pending}>
          Copy diagnostics
        </Button>
        <Button variant="outline" onClick={openLogs} disabled={pending}>
          Open logs folder
        </Button>
      </div>
      <p aria-live="polite" className="text-sm break-all text-muted-foreground empty:hidden">
        {message ?? ""}
      </p>
    </div>
  );
}

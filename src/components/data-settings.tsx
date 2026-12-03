"use client";

import { useActionState, useState, useTransition } from "react";
import { Loader2Icon } from "lucide-react";
import { cancelImportAction, confirmImportAction, previewImportAction, type ImportFormState } from "@/app/settings/data-actions";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Export my data (a download) and Import my data (choose an archive, see what it holds, confirm to replace everything). */
export function DataSettings() {
  const [state, setState] = useState<ImportFormState>({ status: "idle" });
  const [previewState, previewAction, previewing] = useActionState(async (previous: ImportFormState, data: FormData) => {
    const next = await previewImportAction(previous, data);
    setState(next);
    return next;
  }, { status: "idle" } as ImportFormState);
  const [confirming, startTransition] = useTransition();
  const shown = state.status === "idle" ? previewState : state;
  const pending = previewing || confirming;

  function confirm(id: string) {
    // Goes to the home page once imported; it only returns to refuse.
    startTransition(async () => setState(await confirmImportAction(id)));
  }

  function cancel() {
    startTransition(async () => setState(await cancelImportAction()));
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h3 className="text-sm font-medium">Export my data</h3>
        <p className="text-sm text-muted-foreground">
          One file holding everything: your master profile, CV versions, applications, cover letters, leads, runs and settings. Your Claude token is not in
          it; on another computer, add it again in setup.
        </p>
        <a href="/settings/data/export" download className={buttonVariants({ variant: "secondary" })}>
          Export my data
        </a>
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-medium">Import my data</h3>
        <p className="text-sm text-muted-foreground">Replace everything in this app with an export. Nothing is merged: what is here now is gone afterwards.</p>
        {shown.status === "preview" ? (
          <Alert>
            <AlertTitle>Replace all your data with this export?</AlertTitle>
            <AlertDescription className="space-y-3">
              <p>
                Exported {new Date(shown.preview.exportedAt).toLocaleString()} from Job Hunt {shown.preview.appVersion}:{" "}
                {count(shown.preview.counts.cvVersions, "CV version", "CV versions")} and {count(shown.preview.counts.applications, "application", "applications")}.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button variant="destructive" onClick={() => confirm(shown.id)} disabled={pending}>
                  {confirming && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                  {confirming ? "Importing…" : "Replace my data"}
                </Button>
                <Button variant="outline" onClick={cancel} disabled={pending}>
                  Cancel
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        ) : (
          <form action={previewAction} onSubmit={() => setState({ status: "idle" })} className="flex flex-wrap items-end gap-2">
            <div className="grid gap-1.5">
              <Label htmlFor="data-import-file">Export file</Label>
              <Input id="data-import-file" name="file" type="file" accept=".zip,application/zip" required className="max-w-md" />
            </div>
            <Button type="submit" variant="secondary" disabled={pending}>
              {previewing ? "Reading…" : "Import"}
            </Button>
          </form>
        )}
        {shown.status === "error" && (
          <Alert variant="destructive">
            <AlertDescription>{shown.message}</AlertDescription>
          </Alert>
        )}
      </div>
    </div>
  );
}

"use client";

import { useRef, useState, useTransition } from "react";
import { Loader2Icon } from "lucide-react";
import { importCvAction, skipImportAction } from "@/app/setup/actions";
import type { ClaudeCodeError } from "@/agent/claude-code-check";
import { ClaudeCodeErrorAlert } from "@/components/claude-code-error";
import { announceRunsChanged } from "@/components/runs-changed";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { describeReadError, MAX_CV_FILE_BYTES } from "@/setup/read-cv-text";

/**
 * Step 2: Import. Upload a PDF or DOCX, paste text (from LinkedIn or anywhere else), or both; the file's text is read
 * in code and only the text is kept. Submitting starts the setup extraction run and goes to the gap interview. Skipping
 * goes on with no run.
 */
export function ImportStep({ standalone }: { standalone: boolean }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [claudeCodeError, setClaudeCodeError] = useState<ClaudeCodeError | null>(null);
  const form = useRef<HTMLFormElement>(null);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setClaudeCodeError(null);
    const data = new FormData(event.currentTarget);
    const file = data.get("file");
    if (file instanceof File && file.size > MAX_CV_FILE_BYTES) {
      setError(describeReadError("too-large"));
      return;
    }
    startTransition(async () => {
      // Goes on by redirecting; it only returns to refuse.
      const refused = await importCvAction(standalone, data);
      if (refused.status === "claude-code") setClaudeCodeError(refused.error);
      else setError(refused.message);
      announceRunsChanged();
    });
  }

  function skip() {
    startTransition(async () => {
      await skipImportAction(standalone);
    });
  }

  return (
    <form ref={form} onSubmit={submit} className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Import your CV and Claude builds your master profile from it, then asks about what is missing. You can add both a file and pasted text: they are
        joined into one. Nothing is kept of the file but its text.
      </p>
      <div className="grid gap-1.5">
        <Label htmlFor="import-file">CV file (PDF or DOCX, up to 10 MB)</Label>
        <Input id="import-file" name="file" type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="max-w-md" />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="import-text">Or paste text</Label>
        <Textarea id="import-text" name="text" className="min-h-48" placeholder="Your CV, or your LinkedIn profile copied as text…" />
      </div>
      {claudeCodeError && <ClaudeCodeErrorAlert error={claudeCodeError} />}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
          {pending ? "Importing…" : "Import"}
        </Button>
        <Button type="button" variant="outline" onClick={skip} disabled={pending}>
          Skip
        </Button>
        <span className="text-sm text-muted-foreground">Skipping goes straight to the review: you fill in your master profile by hand.</span>
      </div>
    </form>
  );
}

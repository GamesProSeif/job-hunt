"use client";

import { useDeferredValue, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Loader2Icon, SparklesIcon } from "lucide-react";
import type { ClaudeCodeError } from "@/agent/claude-code-check";
import { saveCoverLetterAction, type SaveCoverLetterResult } from "@/app/applications/actions";
import { startCoverLetterAction } from "@/app/applications/cover-letter-actions";
import { useConfirm } from "@/components/confirm-dialog";
import { ClaudeCodeErrorAlert } from "@/components/claude-code-error";
import { RefreshWhileActive } from "@/components/refresh-while-active";
import { RunProgress, type RunProgressLabels } from "@/components/run-progress";
import { announceRunsChanged } from "@/components/runs-changed";
import { draftToCoverLetterInput, type CoverLetterDraft } from "@/cover-letters/draft";
import { coverLetterCss, coverLetterMarkup } from "@/cover-letters/markup";
import { parseCoverLetter } from "@/cover-letters/schema";
import type { CoverLetterRunResult } from "@/cover-letters/write-cover-letter";
import type { Cv } from "@/cv/schema";
import { isActiveStatus, isFinalStatus, type RunEvent } from "@/runs/types";
import type { RunSummary } from "@/runs/view";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AddButton, EditorIssues, ListEditor, TextField } from "@/components/cv-editor/fields";
import { EditorLayout, PreviewPane, useEditorIssues, useLeaveWarning } from "@/components/cv-editor/editor-layout";
import { cn } from "@/lib/utils";

type Props = {
  applicationId: number;
  /** "AI Engineer at Acme" */
  applicationLabel: string;
  /** The letter to start from: the saved one, or a starter for a new letter. */
  initial: CoverLetterDraft;
  /** Whether the application has a saved letter yet. */
  exists: boolean;
  /** The header of the application's CV, printed at the top of the letter. */
  sender: Cv["header"];
  /** ISO date the letter is dated: the day applied. */
  date: string;
  fontCss: string;
  /** Why a cover letter run cannot start, or null. */
  blocker: string | null;
  /** The application's active cover letter run, or else its latest one. */
  run: RunSummary | null;
  /** The events of `run` when it has not succeeded. */
  events: RunEvent[];
  /** `run`'s result when it succeeded. */
  result: CoverLetterRunResult | null;
};

const RUN_LABELS: RunProgressLabels = {
  working: "Writing the cover letter…",
  starting: "Starting the cover letter run…",
  failed: "The cover letter run failed",
};

const LEAVE_WARNING = "Your unsaved changes to this cover letter are lost.";

const sameDraft = (a: CoverLetterDraft, b: CoverLetterDraft) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Writes or edits an application's cover letter field by field, beside a live preview in the CV's style. Saving
 * validates against the same schema as the CLI; leaving with unsaved changes asks first. "Draft with Claude" starts a
 * cover letter run, shows its progress and questions, and loads the letter it saves as the saved letter.
 */
export function CoverLetterEditor({ applicationId, applicationLabel, initial, exists, sender, date, fontCss, blocker, run, events, result: runResult }: Props) {
  const router = useRouter();
  const confirm = useConfirm();
  const [saved, setSaved] = useState<CoverLetterDraft | null>(exists ? initial : null);
  const [draft, setDraft] = useState(initial);
  // The run whose letter this editor holds (a run that succeeded before the page opened has nothing to load).
  const [loadedRunId, setLoadedRunId] = useState(run?.status === "succeeded" ? run.id : null);
  const [drafted, setDrafted] = useState<CoverLetterRunResult | null>(null);
  const [starting, startStarting] = useTransition();
  const [claudeCodeError, setClaudeCodeError] = useState<ClaudeCodeError | null>(null);
  const [startMessage, setStartMessage] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [result, setResult] = useState<SaveCoverLetterResult | null>(null);
  const [saving, startSaving] = useTransition();

  const check = useMemo(() => parseCoverLetter(draftToCoverLetterInput(draft)), [draft]);
  const issues = useMemo(() => (check.success ? [] : check.issues), [check]);
  const dirty = saved === null || !sameDraft(draft, saved);
  const active = run !== null && (run.status === "queued" || isActiveStatus(run.status));
  const retry = run !== null && isFinalStatus(run.status) && run.status !== "succeeded";

  // A run succeeded since the page opened: its letter is saved, so it becomes the saved letter and what is edited.
  if (run?.status === "succeeded" && runResult && run.id !== loadedRunId && exists) {
    setLoadedRunId(run.id);
    setSaved(initial);
    setDraft(initial);
    setShowAll(false);
    setResult(null);
    setDrafted(runResult);
  }

  const deferredDraft = useDeferredValue(draft);
  const previewMarkup = useMemo(() => {
    const input = draftToCoverLetterInput(deferredDraft);
    // Show what is written so far: blank paragraphs are left out rather than printed as gaps.
    const letter = { ...input, paragraphs: input.paragraphs.filter((p) => p.trim()) };
    return coverLetterMarkup({ sender, date, letter });
  }, [deferredDraft, sender, date]);

  useLeaveWarning(dirty);
  const { context: issuesContext, resetTouched } = useEditorIssues(issues, showAll);

  function edit(next: CoverLetterDraft) {
    setDraft(next);
    if (result?.status === "saved") setResult(null);
    setDrafted(null);
  }

  async function draftWithClaude() {
    // A letter not saved yet only has changes once it differs from the starter.
    const hasChanges = saved === null ? !sameDraft(draft, initial) : dirty;
    if (
      (saved !== null || hasChanges) &&
      !(await confirm({
        title: saved !== null ? "Replace this cover letter?" : "Discard your changes?",
        description: [
          saved !== null && "Claude's draft replaces the cover letter this application has.",
          hasChanges && "Your unsaved changes to this cover letter are discarded.",
        ]
          .filter(Boolean)
          .join(" "),
        confirmLabel: "Draft with Claude",
        destructive: true,
      }))
    )
      return;
    setClaudeCodeError(null);
    setStartMessage(null);
    startStarting(async () => {
      const started = await startCoverLetterAction(applicationId);
      if (started.status === "claude-code") setClaudeCodeError(started.error);
      else if (started.status === "blocked") setStartMessage(started.reason === "not-found" ? "This application no longer exists." : blocker);
      else announceRunsChanged();
      if (started.status === "already-active") router.refresh();
    });
  }

  function save() {
    setShowAll(true);
    if (!check.success) {
      setResult({ status: "invalid", issues: check.issues });
      return;
    }
    const sent = draft;
    startSaving(async () => {
      const outcome = await saveCoverLetterAction(applicationId, draftToCoverLetterInput(sent));
      setResult(outcome);
      if (outcome.status === "saved") {
        setSaved(sent);
        setShowAll(false);
        resetTouched();
      }
    });
  }

  const status = saving ? "Saving…" : dirty ? (saved ? "Unsaved changes" : "Not saved yet") : result?.status === "saved" ? "Saved" : "No changes";

  return (
    <EditorIssues.Provider value={issuesContext}>
      <EditorLayout
        backHref={`/applications/${applicationId}`}
        backLabel={applicationLabel}
        leaveWarning={LEAVE_WARNING}
        dirty={dirty}
        heading={exists ? "Edit cover letter" : "Write cover letter"}
        status={status}
        actions={
          <>
            {saved && !dirty && (
              <a href={`/applications/${applicationId}/cover-letter/pdf`} target="_blank" className="text-sm hover:underline">
                Open PDF
              </a>
            )}
            <Button type="submit" form="cover-letter-editor" disabled={saving || !dirty || active}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </>
        }
        alerts={
          <>
            {result?.status === "invalid" && !check.success && (
              <Alert variant="destructive">
                <AlertTitle>Not saved</AlertTitle>
                <AlertDescription>Fix the highlighted fields and save again.</AlertDescription>
              </Alert>
            )}
            {result?.status === "error" && (
              <Alert variant="destructive">
                <AlertTitle>Not saved</AlertTitle>
                <AlertDescription>{result.message}</AlertDescription>
              </Alert>
            )}
          </>
        }
        preview={
          <PreviewPane
            documentName="Cover letter"
            pageBudget={1}
            overflowAdvice="Trim it to fit on one page."
            markup={previewMarkup}
            css={coverLetterCss}
            fontCss={fontCss}
          />
        }
      >
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Draft with Claude</CardTitle>
              <CardDescription>
                Claude writes the letter from your master profile, this application&apos;s CV version and its job description. It asks what it
                needs once, usually why you want to work at {draft.recipient.company || "this company"}, then checks the letter fits on one page and only
                states facts and numbers from those and your answers. You edit the result as usual.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <RefreshWhileActive active={run?.status === "queued"} />
              <div className="flex flex-wrap items-center gap-3">
                {active ? (
                  <Link href={`/runs#run-${run.id}`} className={cn(buttonVariants({ variant: "outline" }))}>
                    <Loader2Icon data-icon="inline-start" className="animate-spin" />
                    {run.status === "queued" ? "Queued: view run" : "Running: view run"}
                  </Link>
                ) : (
                  <Button type="button" onClick={draftWithClaude} disabled={starting || blocker !== null}>
                    {starting ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <SparklesIcon data-icon="inline-start" />}
                    {retry ? "Run again" : "Draft with Claude"}
                  </Button>
                )}
                {blocker && !active && <p className="text-sm text-muted-foreground">{blocker}</p>}
                {startMessage && <p className="text-sm text-destructive">{startMessage}</p>}
              </div>
              {claudeCodeError && <ClaudeCodeErrorAlert error={claudeCodeError} />}
              {run && run.status !== "succeeded" && <RunProgress key={run.id} run={run} events={events} labels={RUN_LABELS} />}
              {drafted && (
                <p className="text-sm">
                  Claude saved this letter{drafted.replacedExisting ? ", replacing the one this application had" : ""}. Edit it below and save as usual.
                </p>
              )}
            </CardContent>
          </Card>

          <form
            id="cover-letter-editor"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              save();
            }}
          >
            <fieldset disabled={active} className="min-w-0 space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle>Recipient</CardTitle>
                </CardHeader>
                <CardContent className="grid gap-4 sm:grid-cols-2">
                  <TextField
                    label="Name (optional)"
                    path="recipient.name"
                    placeholder="e.g. Jane Doe"
                    value={draft.recipient.name}
                    onChange={(name) => edit({ ...draft, recipient: { ...draft.recipient, name } })}
                  />
                  <TextField
                    label="Company"
                    path="recipient.company"
                    value={draft.recipient.company}
                    onChange={(company) => edit({ ...draft, recipient: { ...draft.recipient, company } })}
                  />
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Letter</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <TextField label="Greeting" path="greeting" value={draft.greeting} onChange={(greeting) => edit({ ...draft, greeting })} />
                  <div className="space-y-2">
                    <ListEditor
                      items={draft.paragraphs}
                      onChange={(paragraphs) => edit({ ...draft, paragraphs })}
                      itemLabel={(i) => `paragraph ${i + 1}`}
                      className="space-y-3"
                      renderItem={(paragraph, i, set, controls) => (
                        <div className="flex items-start gap-2">
                          <TextField label={`Paragraph ${i + 1}`} multiline path={`paragraphs.${i}`} value={paragraph} onChange={set} className="flex-1" />
                          <div className="pt-6">{controls}</div>
                        </div>
                      )}
                    />
                    {showAll && draft.paragraphs.length === 0 && (
                      <p className="text-sm text-destructive">Write at least one paragraph.</p>
                    )}
                    <AddButton onClick={() => edit({ ...draft, paragraphs: [...draft.paragraphs, ""] })}>Add paragraph</AddButton>
                  </div>
                  <TextField label="Sign-off" path="signOff" value={draft.signOff} onChange={(signOff) => edit({ ...draft, signOff })} />
                  <p className="text-sm text-muted-foreground">
                    The header and the name under the sign-off come from the application&apos;s CV; the letter is dated the day applied.
                  </p>
                </CardContent>
              </Card>
            </fieldset>
          </form>
        </div>
      </EditorLayout>
    </EditorIssues.Provider>
  );
}

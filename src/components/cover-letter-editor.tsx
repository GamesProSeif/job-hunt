"use client";

import { useDeferredValue, useMemo, useState, useTransition } from "react";
import { saveCoverLetterAction, type SaveCoverLetterResult } from "@/app/applications/actions";
import { draftToCoverLetterInput, type CoverLetterDraft } from "@/cover-letters/draft";
import { coverLetterCss, coverLetterMarkup } from "@/cover-letters/markup";
import { parseCoverLetter } from "@/cover-letters/schema";
import type { Cv } from "@/cv/schema";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AddButton, EditorIssues, ListEditor, TextField } from "@/components/cv-editor/fields";
import { EditorLayout, PreviewPane, useEditorIssues, useLeaveWarning } from "@/components/cv-editor/editor-layout";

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
};

const LEAVE_WARNING = "You have unsaved changes to this cover letter. Leave this page anyway?";

const sameDraft = (a: CoverLetterDraft, b: CoverLetterDraft) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Writes or edits an application's cover letter field by field, beside a live preview in the CV's style. Saving
 * validates against the same schema as the CLI; leaving with unsaved changes asks first.
 */
export function CoverLetterEditor({ applicationId, applicationLabel, initial, exists, sender, date, fontCss }: Props) {
  const [saved, setSaved] = useState<CoverLetterDraft | null>(exists ? initial : null);
  const [draft, setDraft] = useState(initial);
  const [showAll, setShowAll] = useState(false);
  const [result, setResult] = useState<SaveCoverLetterResult | null>(null);
  const [saving, startSaving] = useTransition();

  const check = useMemo(() => parseCoverLetter(draftToCoverLetterInput(draft)), [draft]);
  const issues = useMemo(() => (check.success ? [] : check.issues), [check]);
  const dirty = saved === null || !sameDraft(draft, saved);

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
            <Button type="submit" form="cover-letter-editor" disabled={saving || !dirty}>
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
        <form
          id="cover-letter-editor"
          noValidate
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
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
        </form>
      </EditorLayout>
    </EditorIssues.Provider>
  );
}

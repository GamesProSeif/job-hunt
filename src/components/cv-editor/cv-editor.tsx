"use client";

import { useDeferredValue, useEffect, useMemo, useState, useTransition } from "react";
import { saveCvAction, type SaveCvResult } from "@/app/cv/actions";
import { completeStepAction } from "@/app/setup/actions";
import { saveMasterProfileAction } from "@/app/profile/actions";
import {
  checkDraft,
  cvToDraft,
  describePath,
  draftToCvInput,
  emptyDraft,
  moveItem,
  newSection,
  SECTION_LABELS,
  type CvDraft,
  type SectionKind,
} from "@/cv/draft";
import type { Cv, CvIssue } from "@/cv/schema";
import { harvardMarkup } from "@/cv/harvard";
import { pagesLabel, type PageLimit } from "@/cv/page-limit";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EditorIssues, ItemControls, TextField } from "./fields";
import { SelectField } from "@/components/select-field";
import { EditorLayout, PreviewPane, useEditorIssues, useLeaveWarning } from "./editor-layout";
import { HeaderEditor, SectionBodyEditor } from "./sections";
import { CreateFromProfileButton } from "@/components/create-from-profile-button";

/**
 * What the editor edits: a CV version, previewed in the Harvard style with `fontCss` and judged against the user's
 * `pageLimit`, or the master profile, which is a store of data rather than a CV, so it has no preview and no page limit
 * (and a null `cv` until it is first saved).
 */
export type CvEditorTarget =
  | { kind: "version"; id: number; name: string; fontCss: string; pageLimit: PageLimit }
  | { kind: "master-profile" };

/** The master profile editor hosted in a setup step: its own heading and back link, and Next once the profile is saved. */
export type HostedInSetup = { step: "review"; standalone: boolean; heading: string; backHref: string; backLabel: string };

type Props = { target: CvEditorTarget; cv: Cv | null; hosted?: HostedInSetup };

type StoredDraft = { draft: CvDraft; base: CvDraft };

const LEAVE_WARNING = "You have unsaved changes. Leave this page anyway? They stay in this browser as a draft until you save or discard them.";

function storageKey(target: CvEditorTarget): string {
  return `cv-editor-draft:${target.kind === "version" ? target.id : "master-profile"}`;
}

const sameDraft = (a: CvDraft, b: CvDraft) => JSON.stringify(a) === JSON.stringify(b);

/** The unsaved draft left in this browser by an earlier visit, if any. */
function readStoredDraft(key: string): StoredDraft | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const stored = JSON.parse(raw) as StoredDraft;
    // Throws on a draft that isn't shaped like one (corrupt, or from an older editor), which is then ignored.
    checkDraft(stored.draft);
    checkDraft(stored.base);
    return stored;
  } catch {
    return null;
  }
}

function writeStoredDraft(key: string, stored: StoredDraft | null): void {
  try {
    if (stored) localStorage.setItem(key, JSON.stringify(stored));
    else localStorage.removeItem(key);
  } catch {
    // Storage is unavailable (private window, quota): the leave warnings still guard the draft.
  }
}

type Restored = { savedChangedSince: boolean };

/**
 * Edits a CV version's or the master profile's content field by field. A version gets a live Harvard-style preview
 * that warns past the page limit; the master profile is never rendered, so it has none. Unsaved changes are kept in this
 * browser and restored on the next visit, and leaving the page asks first.
 */
export function CvEditor({ target, cv, hosted }: Props) {
  const key = storageKey(target);
  const isProfile = target.kind === "master-profile";
  // Rendered on the client only (see ./index.tsx), so reading storage while initialising state is safe.
  const [initial] = useState(() => {
    const base = cv ? cvToDraft(cv) : emptyDraft();
    const stored = readStoredDraft(key);
    if (stored && !sameDraft(stored.draft, base)) {
      return { base, draft: stored.draft, restored: { savedChangedSince: !sameDraft(stored.base, base) } as Restored | null };
    }
    return { base, draft: base, restored: null as Restored | null };
  });
  const [saved, setSaved] = useState(initial.base);
  const [draft, setDraft] = useState(initial.draft);
  const [restored, setRestored] = useState(initial.restored);
  const [showAll, setShowAll] = useState(false);
  const [result, setResult] = useState<SaveCvResult | null>(null);
  const [saving, startSaving] = useTransition();
  const [newKind, setNewKind] = useState<SectionKind>("projects");
  const [advancing, startAdvancing] = useTransition();
  const [nextError, setNextError] = useState<string | null>(null);

  const check = useMemo(() => checkDraft(draft), [draft]);
  const dirty = useMemo(() => !sameDraft(draft, saved), [draft, saved]);

  // Whether a master profile is stored: until then there is nothing to make a version from.
  const [profileSaved, setProfileSaved] = useState(cv !== null);

  useEffect(() => writeStoredDraft(key, dirty ? { draft, base: saved } : null), [key, draft, saved, dirty]);

  useLeaveWarning(dirty);
  const { context: issuesContext, resetTouched } = useEditorIssues(check.issues, showAll);

  function edit(next: CvDraft) {
    setDraft(next);
    if (result?.status === "saved") setResult(null);
  }

  function setSections(sections: CvDraft["sections"]) {
    edit({ ...draft, sections });
  }

  function save() {
    setShowAll(true);
    if (!check.valid) {
      setResult({ status: "invalid", issues: check.issues });
      return;
    }
    const sent = draft;
    // What the server stores: trimmed, blank optionals dropped, skills re-joined. Comparing against it keeps
    // "unsaved changes" and a restored draft's "changed since" notice honest.
    const storedDraft = cvToDraft(check.cv);
    startSaving(async () => {
      const input = draftToCvInput(sent);
      const outcome = isProfile ? await saveMasterProfileAction(input) : await saveCvAction(target.id, input);
      setResult(outcome);
      if (outcome.status === "saved") {
        setSaved(storedDraft);
        setProfileSaved(true);
        setDraft((current) => (current === sent ? storedDraft : current));
        setShowAll(false);
        resetTouched();
        setRestored(null);
      }
    });
  }

  function next() {
    if (!hosted) return;
    setNextError(null);
    startAdvancing(async () => {
      // Goes on by redirecting; it only returns to refuse.
      const refused = await completeStepAction(hosted.step, hosted.standalone);
      setNextError(refused.message);
    });
  }

  function discard() {
    setDraft(saved);
    setRestored(null);
    setResult(null);
    setShowAll(false);
    resetTouched();
  }

  const status = saving ? "Saving…" : dirty ? "Unsaved changes" : result?.status === "saved" ? "Saved" : "No changes";

  return (
    <EditorIssues.Provider value={issuesContext}>
      <EditorLayout
        backHref={hosted ? hosted.backHref : isProfile ? "/cv" : `/cv/${target.id}`}
        backLabel={hosted ? hosted.backLabel : isProfile ? "CV versions" : target.name}
        leaveWarning={LEAVE_WARNING}
        dirty={dirty}
        heading={hosted ? hosted.heading : isProfile ? "Master profile" : "Edit CV"}
        status={status}
        actions={
          <>
            {isProfile && !hosted && (
              <CreateFromProfileButton
                disabled={!profileSaved || dirty || saving}
                title={!profileSaved ? "Save the profile first" : dirty ? "Save or discard your changes first" : undefined}
              />
            )}
            {dirty && (
              <Button type="button" variant="ghost" onClick={discard} disabled={saving}>
                Discard changes
              </Button>
            )}
            <Button type="submit" form="cv-editor" disabled={saving || !dirty}>
              {saving ? "Saving…" : "Save"}
            </Button>
            {hosted && (
              <Button
                type="button"
                onClick={next}
                disabled={!profileSaved || dirty || saving || advancing}
                title={!profileSaved ? "Save the profile first" : dirty ? "Save or discard your changes first" : undefined}
              >
                {advancing ? "Going on…" : hosted.standalone ? "Done" : "Next"}
              </Button>
            )}
          </>
        }
        alerts={
          <>
            {isProfile && (
              <Alert>
                <AlertTitle>Everything, with no page limit</AlertTitle>
                <AlertDescription>
                  Put every role, project, bullet and skill here. It is never sent: each CV version is cut down from it.
                </AlertDescription>
              </Alert>
            )}
            {restored && (
              <Alert>
                <AlertTitle>Restored your unsaved changes</AlertTitle>
                <AlertDescription>
                  {restored.savedChangedSince
                    ? "The saved CV has changed since you made them, so check them before saving."
                    : "They were kept from your last visit."}{" "}
                  <button type="button" className="underline" onClick={discard}>
                    Discard them
                  </button>
                </AlertDescription>
              </Alert>
            )}
            {nextError && (
              <Alert variant="destructive">
                <AlertDescription>{nextError}</AlertDescription>
              </Alert>
            )}
            <SaveResult result={result} draft={draft} liveIssues={check.issues} />
          </>
        }
        preview={target.kind === "version" && <CvPreview cv={check.cv} fontCss={target.fontCss} pageLimit={target.pageLimit} />}
      >
        <form
          id="cv-editor"
          noValidate
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <Card>
            <CardHeader>
              <CardTitle>Header</CardTitle>
            </CardHeader>
            <CardContent>
              <HeaderEditor header={draft.header} onChange={(header) => edit({ ...draft, header })} />
            </CardContent>
          </Card>

          {draft.sections.map((section, index) => {
            const path = `sections.${index}`;
            const setSection = (next: typeof section) => setSections(draft.sections.map((s, i) => (i === index ? next : s)));
            return (
              // Index keys are safe: every input is controlled, so values follow the data when sections move.
              <Card key={index}>
                <CardHeader className="flex flex-row items-start gap-2">
                  <div className="flex-1">
                    <TextField
                      label={`${SECTION_LABELS[section.kind]} section heading`}
                      path={`${path}.heading`}
                      value={section.heading}
                      onChange={(heading) => setSection({ ...section, heading })}
                    />
                  </div>
                  <ItemControls
                    label={`${section.heading || SECTION_LABELS[section.kind]} section`}
                    index={index}
                    count={draft.sections.length}
                    onMove={(to) => setSections(moveItem(draft.sections, index, to))}
                    onRemove={() => setSections(draft.sections.filter((_, i) => i !== index))}
                  />
                </CardHeader>
                <CardContent>
                  <SectionBodyEditor path={path} section={section} onChange={setSection} />
                </CardContent>
              </Card>
            );
          })}

          <div className="flex items-center gap-2">
            <SelectField
              aria-label="Kind of section to add"
              className="w-40"
              value={newKind}
              onValueChange={(kind) => setNewKind(kind as SectionKind)}
              options={(Object.keys(SECTION_LABELS) as SectionKind[]).map((kind) => ({ value: kind, label: SECTION_LABELS[kind] }))}
            />
            <Button type="button" variant="outline" onClick={() => setSections([...draft.sections, newSection(newKind)])}>
              Add section
            </Button>
          </div>
        </form>
      </EditorLayout>
    </EditorIssues.Provider>
  );
}

/** A version's live preview, re-rendered as the draft changes (deferred, so typing stays responsive). */
function CvPreview({ cv, fontCss, pageLimit }: { cv: Cv; fontCss: string; pageLimit: PageLimit }) {
  const deferred = useDeferredValue(cv);
  const markup = useMemo(() => harvardMarkup(deferred), [deferred]);
  return (
    <PreviewPane
      documentName="CV"
      pageBudget={pageLimit}
      overflowAdvice={`Keep it to ${pagesLabel(pageLimit)}, the page limit: tighten bullets or drop older entries.`}
      markup={markup}
      fontCss={fontCss}
    />
  );
}

/** The last save's outcome. After a refused save, the list of problems follows the draft as the user fixes them. */
function SaveResult({ result, draft, liveIssues }: { result: SaveCvResult | null; draft: CvDraft; liveIssues: CvIssue[] }) {
  if (result?.status === "error") {
    return (
      <Alert variant="destructive">
        <AlertTitle>Not saved</AlertTitle>
        <AlertDescription>{result.message}</AlertDescription>
      </Alert>
    );
  }
  // The server checks with the same schema as the editor, so the editor's live issues are the ones it reported.
  if (result?.status === "invalid" && liveIssues.length > 0) return <IssueList issues={liveIssues} draft={draft} />;
  return null;
}

function IssueList({ issues, draft }: { issues: CvIssue[]; draft: CvDraft }) {
  return (
    <Alert variant="destructive">
      <AlertTitle>Fix {issues.length === 1 ? "this problem" : `these ${issues.length} problems`} before saving</AlertTitle>
      <AlertDescription>
        <ul className="list-disc pl-4">
          {issues.map((issue) => (
            <li key={`${issue.path}:${issue.message}`}>
              {describePath(draft, issue.path)}: {issue.message}
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}

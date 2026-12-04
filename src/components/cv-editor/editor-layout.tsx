"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useConfirm } from "@/components/confirm-dialog";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { CvIssue } from "@/cv/schema";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { pagesLabel } from "@/cv/page-limit";
import { LivePreview } from "./live-preview";

/** While `dirty`, closing or reloading the tab asks first. */
export function useLeaveWarning(dirty: boolean): void {
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
}

/**
 * The value for `EditorIssues.Provider`: a field shows its issues once the user has left it, or all fields do when
 * `showAll` (after a save attempt). `resetTouched` forgets which fields were left, after a save.
 */
export function useEditorIssues(issues: CvIssue[], showAll: boolean) {
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const context = useMemo(
    () => ({ issues, showAll, touched, touch: (path: string) => setTouched((t) => (t.has(path) ? t : new Set(t).add(path))) }),
    [issues, showAll, touched],
  );
  return { context, resetTouched: () => setTouched(new Set()) };
}

type EditorLayoutProps = {
  backHref: string;
  backLabel: string;
  /** Asked before following the back link while there are unsaved changes. */
  leaveWarning: string;
  dirty: boolean;
  heading: string;
  /** "Saving…", "Unsaved changes", … */
  status: string;
  /** Buttons and links at the end of the sticky header bar. */
  actions: ReactNode;
  /** Alerts between the header bar and the form (save results, restored drafts). */
  alerts?: ReactNode;
  /** Shown beside the form; without one the form takes a single column (the master profile, which is never rendered). */
  preview?: ReactNode;
  /** The form. */
  children: ReactNode;
};

/** A full-width editor page: a sticky header bar with a guarded back link, then the form beside its preview, if any. */
export function EditorLayout({ backHref, backLabel, leaveWarning, dirty, heading, status, actions, alerts, preview, children }: EditorLayoutProps) {
  const router = useRouter();
  const confirm = useConfirm();
  return (
    // A wide layout (see AppShell): the form and the preview sit side by side once the content area, not the
    // viewport, is wide enough, so an open sidebar never squeezes them into overlapping.
    <div data-layout="wide" className="@container space-y-4">
      <div className="sticky top-12 z-10 -mx-2 flex flex-wrap md:top-0 items-center justify-between gap-3 border-b bg-background/95 px-2 py-3 backdrop-blur">
        <div>
          <Link
            href={backHref}
            className="text-sm text-muted-foreground hover:underline"
            onNavigate={(event) => {
              if (!dirty) return;
              event.preventDefault();
              void confirm({ title: "Leave this page?", description: leaveWarning, confirmLabel: "Leave", destructive: true }).then((leave) => {
                if (leave) router.push(backHref);
              });
            }}
          >
            ← {backLabel}
          </Link>
          <h1 className="text-2xl font-semibold">{heading}</h1>
        </div>
        <div className="flex items-center gap-3">
          <span aria-live="polite" className="text-sm text-muted-foreground">
            {status}
          </span>
          {actions}
        </div>
      </div>
      {alerts}
      {preview ? (
        <div className="grid items-start gap-6 @4xl:grid-cols-2">
          <div className="min-w-0">{children}</div>
          <aside className="min-w-0 space-y-2 @4xl:sticky @4xl:top-24 @4xl:max-h-[calc(100vh-7rem)] @4xl:overflow-y-auto">{preview}</aside>
        </div>
      ) : (
        <div className="max-w-4xl">{children}</div>
      )}
    </div>
  );
}

type PreviewPaneProps = {
  /** "CV", "Cover letter" */
  documentName: string;
  /** The most pages the document may run to: the user's page limit for a CV, 1 for a cover letter (which has no page limit setting). */
  pageBudget: number;
  /** What to do when the document runs past its page budget. */
  overflowAdvice: string;
  markup: string;
  css?: string;
  fontCss: string;
};

/** The live preview with its estimated page count, warning when the document runs past its page budget. */
export function PreviewPane({ documentName, pageBudget, overflowAdvice, markup, css, fontCss }: PreviewPaneProps) {
  const [pages, setPages] = useState<number | null>(null);
  const over = pages !== null && pages > pageBudget;
  return (
    <>
      <div className="flex items-center justify-between">
        <h2 className="font-medium">Preview</h2>
        {pages !== null && (
          <Badge variant={over ? "destructive" : "secondary"} title="Estimated from the preview; the exported PDF gives the exact count">
            about {pagesLabel(pages)}
          </Badge>
        )}
      </div>
      {over && (
        <Alert variant="destructive">
          <AlertTitle>
            {documentName} runs to about {pages} pages
          </AlertTitle>
          <AlertDescription>{overflowAdvice}</AlertDescription>
        </Alert>
      )}
      <LivePreview markup={markup} css={css} title={`${documentName} preview`} fontCss={fontCss} onPageCount={setPages} />
    </>
  );
}

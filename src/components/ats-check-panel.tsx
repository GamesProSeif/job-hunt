"use client";

import { useEffect, useState } from "react";
import type { AtsReport } from "@/ats/check";
import { pageLimitProblem, pagesLabel } from "@/cv/page-limit";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type CheckState =
  | { status: "idle" }
  | { status: "checking" }
  | { status: "done"; report: AtsReport }
  | { status: "error"; message: string };

function Check({ label, passed, children }: { label: string; passed: boolean; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2 font-medium">
        <Badge variant={passed ? "secondary" : "destructive"}>{passed ? "OK" : "Fix"}</Badge>
        {label}
      </div>
      <div className="text-sm text-muted-foreground">{children}</div>
    </div>
  );
}

function Results({ report }: { report: AtsReport }) {
  const { structure } = report;
  const pageProblem = pageLimitProblem(report.pageCount, report.pageLimit);
  return (
    <div className="space-y-4">
      {!report.passed ? (
        <Alert variant="destructive">
          <AlertTitle>{structure.passed ? "Over the page limit" : "An ATS will misread this CV"}</AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-4">
              {report.problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : (
        <Alert>
          <AlertTitle>Reads cleanly</AlertTitle>
          <AlertDescription>
            The PDF&apos;s text has every section in order, the contact details and dates, and nothing lost.
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Check label="Sections in order" passed={structure.sections.passed}>
          {structure.sections.found.join(" → ") || "No section headings found"}
        </Check>
        <Check label="Contact details detected" passed={structure.contact.passed}>
          {structure.contact.fields.map((f) => (
            <div key={f.field}>
              {f.field}: {f.detected ?? "not found"}
            </div>
          ))}
        </Check>
        <Check label="Dates consistent" passed={structure.dates.passed}>
          {[...structure.dates.missing.map((d) => `Missing: ${d}`), ...structure.dates.inconsistent.map((d) => `Other format: ${d}`)].join(
            "; ",
          ) || `${structure.dates.expected.length} date ranges, one format`}
        </Check>
        <Check label="No text lost" passed={structure.text.passed}>
          {structure.text.missing.length === 0 ? "All CV text is in the PDF" : `${structure.text.missing.length} pieces missing`}
        </Check>
        <Check label="Within the page limit" passed={!pageProblem}>
          {pageProblem ?? `${pagesLabel(report.pageCount)}; the limit is ${pagesLabel(report.pageLimit)}`}
        </Check>
      </div>

      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground">Text the ATS reads ({pagesLabel(report.pageCount)})</summary>
        <pre className="mt-2 max-h-96 overflow-auto rounded-md border bg-muted p-3 whitespace-pre-wrap">{report.text}</pre>
      </details>
    </div>
  );
}

/**
 * Runs the structure checks and page count on a CV version's PDF and shows the results: when the button is pressed, or
 * on mount with `autoRun`. Key it by the version (and its last edit) so a changed version is checked again.
 */
export function AtsCheckPanel({ versionId, autoRun = false }: { versionId: number; autoRun?: boolean }) {
  const [state, setState] = useState<CheckState>(autoRun ? { status: "checking" } : { status: "idle" });

  async function runCheck() {
    setState({ status: "checking" });
    await check();
  }

  async function check() {
    try {
      const response = await fetch(`/cv/${versionId}/ats`, { method: "POST" });
      if (!response.ok) throw new Error(await response.text());
      setState({ status: "done", report: (await response.json()) as AtsReport });
    } catch (error) {
      setState({ status: "error", message: error instanceof Error ? error.message : String(error) });
    }
  }

  useEffect(() => {
    if (!autoRun) return;
    void check();
    // Once, on mount: a different version or edit remounts the panel (see the doc comment).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Structure checks</CardTitle>
        <CardDescription>
          Reads the text back out of this version&apos;s PDF the way an applicant tracking system would, and checks it
          against the page limit. How well it covers a job&apos;s requirements is the AI ATS check, on the application.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Button onClick={runCheck} disabled={state.status === "checking"}>
          {state.status === "checking" ? "Checking…" : "Run structure checks"}
        </Button>
        {state.status === "error" && (
          <Alert variant="destructive">
            <AlertTitle>Check failed</AlertTitle>
            <AlertDescription>{state.message}</AlertDescription>
          </Alert>
        )}
        {state.status === "done" && <Results report={state.report} />}
      </CardContent>
    </Card>
  );
}

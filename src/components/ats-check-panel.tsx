"use client";

import { useState } from "react";
import type { AtsReport } from "@/ats/check";
import type { Keyword } from "@/ats/keywords";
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

function KeywordList({ keywords, variant }: { keywords: Keyword[]; variant: "secondary" | "destructive" }) {
  if (keywords.length === 0) return <span className="text-sm text-muted-foreground">None</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {keywords.map((k) => (
        <Badge key={k.term} variant={variant} title={k.category}>
          {k.term}
        </Badge>
      ))}
    </div>
  );
}

function Results({ report }: { report: AtsReport }) {
  const { structure, keywords } = report;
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

      {keywords && (
        <div className="space-y-2">
          <div className="flex items-center gap-2 font-medium">
            Keyword coverage
            <Badge variant={keywords.score !== null && keywords.score < 60 ? "destructive" : "secondary"}>
              {keywords.score === null ? "no keywords found" : `${keywords.score}%`}
            </Badge>
          </div>
          <div className="space-y-1 text-sm">
            <div>Matched</div>
            <KeywordList keywords={keywords.matched} variant="secondary" />
          </div>
          <div className="space-y-1 text-sm">
            <div>Missing</div>
            <KeywordList keywords={keywords.missing} variant="destructive" />
          </div>
        </div>
      )}

      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground">Text the ATS reads ({pagesLabel(report.pageCount)})</summary>
        <pre className="mt-2 max-h-96 overflow-auto rounded-md border bg-muted p-3 whitespace-pre-wrap">{report.text}</pre>
      </details>
    </div>
  );
}

/** Runs the ATS check on a CV version's PDF, optionally against a pasted job description, and shows the results. */
export function AtsCheckPanel({ versionId }: { versionId: number }) {
  const [jobDescription, setJobDescription] = useState("");
  const [state, setState] = useState<CheckState>({ status: "idle" });

  async function runCheck() {
    setState({ status: "checking" });
    try {
      const response = await fetch(`/cv/${versionId}/ats`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobDescription }),
      });
      if (!response.ok) throw new Error(await response.text());
      setState({ status: "done", report: (await response.json()) as AtsReport });
    } catch (error) {
      setState({ status: "error", message: error instanceof Error ? error.message : String(error) });
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>ATS check</CardTitle>
        <CardDescription>
          Reads the text back out of this version&apos;s PDF the way an applicant tracking system would. Paste a job
          description to score keyword coverage.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <textarea
          aria-label="Job description"
          placeholder="Paste the job description (optional)"
          value={jobDescription}
          onChange={(event) => setJobDescription(event.target.value)}
          rows={6}
          className="w-full rounded-md border bg-background p-2 text-sm"
        />
        <Button onClick={runCheck} disabled={state.status === "checking"}>
          {state.status === "checking" ? "Checking…" : "Run ATS check"}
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

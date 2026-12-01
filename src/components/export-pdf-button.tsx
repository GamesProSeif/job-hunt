"use client";

import { useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { pageLimitProblem, pagesLabel, type PageLimit } from "@/cv/page-limit";

type ExportState =
  | { status: "idle" }
  | { status: "exporting" }
  | { status: "done"; pageCount: number }
  | { status: "error"; message: string };

/** Downloads the version's PDF and reports its page count, warning when it runs past the user's page limit. */
export function ExportPdfButton({ versionId, fileName, pageLimit }: { versionId: number; fileName: string; pageLimit: PageLimit }) {
  const [state, setState] = useState<ExportState>({ status: "idle" });
  const pageProblem = state.status === "done" ? pageLimitProblem(state.pageCount, pageLimit) : null;

  async function exportPdf() {
    setState({ status: "exporting" });
    try {
      const response = await fetch(`/cv/${versionId}/pdf`);
      if (!response.ok) throw new Error(await response.text());
      const pageCount = Number(response.headers.get("X-Page-Count"));
      const url = URL.createObjectURL(await response.blob());
      const link = Object.assign(document.createElement("a"), { href: url, download: fileName });
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setState({ status: "done", pageCount });
    } catch (error) {
      setState({ status: "error", message: error instanceof Error ? error.message : String(error) });
    }
  }

  return (
    <div className="flex max-w-sm flex-col items-end gap-2">
      <div className="flex items-center gap-2">
        {state.status === "done" && (
          <Badge variant={pageProblem ? "destructive" : "secondary"}>{pagesLabel(state.pageCount)}</Badge>
        )}
        <Button onClick={exportPdf} disabled={state.status === "exporting"}>
          {state.status === "exporting" ? "Exporting…" : "Export PDF"}
        </Button>
      </div>
      {pageProblem && (
        <Alert variant="destructive">
          <AlertTitle>Over the page limit</AlertTitle>
          <AlertDescription>{pageProblem} Trim it to fit before sending it.</AlertDescription>
        </Alert>
      )}
      {state.status === "error" && (
        <Alert variant="destructive">
          <AlertTitle>Export failed</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}

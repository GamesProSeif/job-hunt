"use client";

import { useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

type ExportState =
  | { status: "idle" }
  | { status: "exporting" }
  | { status: "done"; pageCount: number }
  | { status: "error"; message: string };

/** Downloads the version's PDF and reports its page count, warning when it runs past one page. */
export function ExportPdfButton({ versionId, fileName }: { versionId: number; fileName: string }) {
  const [state, setState] = useState<ExportState>({ status: "idle" });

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
          <Badge variant={state.pageCount > 1 ? "destructive" : "secondary"}>
            {state.pageCount} {state.pageCount === 1 ? "page" : "pages"}
          </Badge>
        )}
        <Button onClick={exportPdf} disabled={state.status === "exporting"}>
          {state.status === "exporting" ? "Exporting…" : "Export PDF"}
        </Button>
      </div>
      {state.status === "done" && state.pageCount > 1 && (
        <Alert variant="destructive">
          <AlertTitle>CV runs to {state.pageCount} pages</AlertTitle>
          <AlertDescription>Trim it to fit on one page before sending it.</AlertDescription>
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

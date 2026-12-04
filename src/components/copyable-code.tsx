"use client";

import { useEffect, useState } from "react";
import { CheckIcon, CopyIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** A command to run, in a code block with a Copy button. */
export function CopyableCode({ code, label, className }: { code: string; /** What the copy button copies, for screen readers. */ label?: string; className?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), 2000);
    return () => clearTimeout(timer);
  }, [state]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setState("copied");
    } catch {
      setState("failed");
    }
  }

  return (
    <div className={cn("flex items-center gap-2 rounded-lg border bg-muted/60 py-1.5 pr-1.5 pl-3", className)}>
      <code className="min-w-0 flex-1 overflow-x-auto font-mono text-sm whitespace-nowrap">{code}</code>
      <Button type="button" size="sm" variant="ghost" onClick={copy} aria-label={`Copy ${label ?? code}`}>
        {state === "copied" ? <CheckIcon data-icon="inline-start" className="text-emerald-600" /> : <CopyIcon data-icon="inline-start" />}
        {state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : "Copy"}
      </Button>
      <span className="sr-only" aria-live="polite">
        {state === "copied" ? "Copied to the clipboard" : state === "failed" ? "The clipboard could not be written to" : ""}
      </span>
    </div>
  );
}

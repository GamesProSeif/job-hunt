"use client";

// AI Elements `tool` (https://registry.ai-sdk.dev/tool.json), installed as source and adapted: our own `ToolState`
// instead of the AI SDK's `ToolUIPart`, base-ui's Collapsible, and plain preformatted text instead of the shiki
// CodeBlock. A result cut when stored shows as truncated.

import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { CheckCircleIcon, ChevronDownIcon, CircleSlashIcon, ClockIcon, WrenchIcon, XCircleIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

/** Where a tool call is: running (pending), finished (done, error) or never answered because the run ended (stopped). */
export type ToolState = "pending" | "done" | "error" | "stopped";

export type ToolProps = ComponentProps<typeof Collapsible>;

export const Tool = ({ className, ...props }: ToolProps) => <Collapsible className={cn("not-prose w-full rounded-md border", className)} {...props} />;

export type ToolHeaderProps = {
  title: string;
  state: ToolState;
  className?: string;
};

const LABELS: Record<ToolState, string> = { pending: "Running", done: "Completed", error: "Error", stopped: "Stopped" };

const ICONS: Record<ToolState, ReactNode> = {
  pending: <ClockIcon className="size-4 animate-pulse" />,
  done: <CheckCircleIcon className="size-4 text-primary" />,
  error: <XCircleIcon className="size-4 text-destructive" />,
  stopped: <CircleSlashIcon className="size-4 text-muted-foreground" />,
};

export const ToolHeader = ({ className, title, state, ...props }: ToolHeaderProps) => (
  <CollapsibleTrigger className={cn("group flex w-full items-center justify-between gap-4 p-3", className)} {...props}>
    <div className="flex min-w-0 items-center gap-2">
      <WrenchIcon className="size-4 shrink-0 text-muted-foreground" />
      <span className="truncate text-sm font-medium">{title}</span>
      <Badge className="gap-1.5 rounded-full text-xs" variant="secondary">
        {ICONS[state]}
        {LABELS[state]}
      </Badge>
    </div>
    <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[panel-open]:rotate-180" />
  </CollapsibleTrigger>
);

export type ToolContentProps = ComponentProps<typeof CollapsibleContent>;

export const ToolContent = ({ className, ...props }: ToolContentProps) => (
  <CollapsibleContent className={cn("text-popover-foreground outline-none", className)} {...props} />
);

function stringified(value: unknown): string {
  return typeof value === "string" ? value : (JSON.stringify(value, null, 2) ?? "");
}

export type ToolInputProps = ComponentProps<"div"> & {
  input: unknown;
};

export const ToolInput = ({ className, input, ...props }: ToolInputProps) => (
  <div className={cn("space-y-2 overflow-hidden p-4", className)} {...props}>
    <h4 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Parameters</h4>
    <pre className="max-h-64 overflow-auto rounded-md bg-muted/50 p-3 text-xs break-words whitespace-pre-wrap">{stringified(input)}</pre>
  </div>
);

export type ToolOutputProps = ComponentProps<"div"> & {
  output: string | null;
  /** The output was cut when it was stored. */
  truncated?: boolean;
  isError?: boolean;
};

export const ToolOutput = ({ className, output, truncated = false, isError = false, ...props }: ToolOutputProps) => {
  if (output === null) return null;
  return (
    <div className={cn("space-y-2 p-4", className)} {...props}>
      <h4 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{isError ? "Error" : "Result"}</h4>
      <pre
        className={cn(
          "max-h-64 overflow-auto rounded-md p-3 text-xs break-words whitespace-pre-wrap",
          isError ? "bg-destructive/10 text-destructive" : "bg-muted/50 text-foreground",
        )}
      >
        {output}
      </pre>
      {truncated && <p className="text-xs text-muted-foreground">Result truncated: only the start was kept.</p>}
    </div>
  );
};

import type { ClaudeCodeError } from "@/agent/claude-code-check";
import { claudeCodeErrorOf } from "./registry";
import type { Run } from "./store";
import type { RunStatus } from "./types";

/** A run as the pages and client components get it: JSON-safe (dates as ISO strings), with its place in the queue. */
export type RunSummary = {
  id: number;
  kind: string;
  status: RunStatus;
  createdAt: string;
  /** When it began running; null while queued. */
  startedAt: string | null;
  finishedAt: string | null;
  error: string | null;
  /** Set when the run failed because Claude Code was missing or outdated when it left the queue. */
  claudeCodeError: ClaudeCodeError | null;
  /** Place in the queue from 1, oldest first; null unless queued. */
  queuePosition: number | null;
};

export function toRunSummary(run: Run, positions: ReadonlyMap<number, number>): RunSummary {
  return {
    id: run.id,
    kind: run.kind,
    status: run.status,
    createdAt: run.createdAt.toISOString(),
    startedAt: run.startedAt?.toISOString() ?? null,
    finishedAt: run.finishedAt?.toISOString() ?? null,
    error: run.error,
    claudeCodeError: claudeCodeErrorOf(run),
    queuePosition: positions.get(run.id) ?? null,
  };
}

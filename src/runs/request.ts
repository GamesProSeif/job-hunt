import { checkClaudeCode, type ClaudeCodeCheck, type ClaudeCodeError } from "@/agent/claude-code-check";
import type { RunKindRegistry } from "./registry";
import type { Scheduler } from "./scheduler";
import type { Run } from "./store";

export type RequestRunResult = { ok: true; run: Run } | { ok: false; error: ClaudeCodeError };

/**
 * A run requested by the user. A kind that uses Claude Code is checked first: when Claude Code is missing or outdated no
 * run is created and the typed error comes back to show in place. (The scheduler checks again when the run leaves the
 * queue.) Throws `UnknownRunKindError` for an unknown kind.
 */
export async function requestRun(
  { scheduler, kinds, check = checkClaudeCode }: { scheduler: Pick<Scheduler, "start">; kinds: RunKindRegistry; check?: () => Promise<ClaudeCodeCheck> },
  kindId: string,
  input?: unknown,
): Promise<RequestRunResult> {
  if (kinds.require(kindId).usesClaudeCode) {
    const claudeCode = await check();
    if (!claudeCode.ok) return { ok: false, error: claudeCode.error };
  }
  return { ok: true, run: scheduler.start(kindId, input) };
}

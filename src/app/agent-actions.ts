"use server";

import { checkClaudeCode, type ClaudeCodeError } from "@/agent/claude-code-check";

/** Check Claude Code again (the "Check again" button): null when it is usable, else what is wrong. */
export async function recheckClaudeCodeAction(): Promise<ClaudeCodeError | null> {
  const check = await checkClaudeCode();
  return check.ok ? null : check.error;
}

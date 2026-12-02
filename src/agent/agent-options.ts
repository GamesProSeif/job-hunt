import type { Options } from "@anthropic-ai/claude-agent-sdk";

/**
 * The Agent SDK options every agent call shares: the user's own Claude Code (`executablePath`, from the check), the
 * task's model, and no settings or session carried over from the user's machine. `extra` adds the agent's own options.
 */
export function buildAgentOptions({ executablePath, model, extra }: { executablePath: string; model: string; extra?: Options }): Options {
  return {
    settingSources: [],
    persistSession: false,
    ...extra,
    pathToClaudeCodeExecutable: executablePath,
    model,
  };
}

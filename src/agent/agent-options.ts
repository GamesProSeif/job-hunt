import type { Options } from "@anthropic-ai/claude-agent-sdk";
import fs from "node:fs";
import { appPaths } from "@/platform/paths";

/**
 * The Agent SDK options every agent call shares: the user's own Claude Code (`executablePath`, from the check), the
 * task's model, no settings or session carried over from the user's machine, and a working folder of its own in the
 * app's data (created if missing). Otherwise Claude Code would start in the app's working folder, which in the
 * packaged app is its install folder. `extra` adds the agent's own options.
 */
export function buildAgentOptions({ executablePath, model, extra }: { executablePath: string; model: string; extra?: Options }): Options {
  return {
    settingSources: [],
    persistSession: false,
    ...extra,
    pathToClaudeCodeExecutable: executablePath,
    model,
    cwd: agentWorkDir(),
  };
}

function agentWorkDir(): string {
  const dir = appPaths().agentDir;
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

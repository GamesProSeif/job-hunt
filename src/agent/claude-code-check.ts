import { execFile } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import { homedir } from "node:os";
import { posix, win32 } from "node:path";

/**
 * The oldest Claude Code the app accepts: the Agent SDK's pinned `claudeCodeVersion`
 * (node_modules/@anthropic-ai/claude-agent-sdk/package.json). Revisit when the SDK is upgraded.
 */
export const MIN_CLAUDE_CODE_VERSION = "2.1.332";

/** Why Claude Code cannot be used; `message` is the actionable text to show. */
export type ClaudeCodeError =
  | { kind: "missing"; message: string; installCommand: string }
  | { kind: "outdated"; message: string; found: string; minimum: string };

/** Claude Code is usable at `path`, or `error` says why not. */
export type ClaudeCodeCheck = { ok: true; path: string; version: string } | { ok: false; error: ClaudeCodeError };

/** The machine lookups the check makes, injectable for tests. */
export type ClaudeCodeLookups = {
  platform: NodeJS.Platform;
  homedir: string;
  /** The path of `claude` on PATH, if any. */
  findOnPath: () => string | undefined;
  fileExists: (path: string) => boolean;
  /** The output of `claude --version` at `path`; rejects when it cannot run. */
  execVersion: (path: string) => Promise<string>;
};

/** Compare dotted numeric versions: negative, 0 or positive as `a` is older than, equal to or newer than `b`. */
export function compareVersions(a: string, b: string): number {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const difference = (left[i] || 0) - (right[i] || 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** The path functions of `platform`, not of the host, so a check for one platform gives the same paths on any machine. */
function pathsOf(platform: NodeJS.Platform) {
  return platform === "win32" ? win32 : posix;
}

/** The first `name` found in PATH's folders (with `.exe` on Windows), if any. */
export function onPath(name: string, env: Record<string, string | undefined>, platform: NodeJS.Platform): string | undefined {
  const file = platform === "win32" ? `${name}.exe` : name;
  const paths = pathsOf(platform);
  for (const dir of (env.PATH ?? "").split(paths.delimiter)) {
    if (!dir) continue;
    const candidate = paths.join(dir, file);
    try {
      if (!statSync(candidate).isFile()) continue;
      if (platform !== "win32") accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      // not here
    }
  }
  return undefined;
}

/** The lookups on the real machine. */
export function systemLookups(env: Record<string, string | undefined> = process.env): ClaudeCodeLookups {
  const platform = process.platform;
  return {
    platform,
    homedir: platform === "win32" ? (env.USERPROFILE ?? homedir()) : homedir(),
    findOnPath: () => onPath("claude", env, platform),
    fileExists: (path) => {
      try {
        return statSync(path).isFile();
      } catch {
        return false;
      }
    },
    execVersion: (path) =>
      new Promise((resolve, reject) => {
        execFile(path, ["--version"], { timeout: 15_000, windowsHide: true }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
      }),
  };
}

function installCommand(platform: NodeJS.Platform): string {
  return platform === "win32" ? "irm https://claude.ai/install.ps1 | iex" : "curl -fsSL https://claude.ai/install.sh | bash";
}

function missing(platform: NodeJS.Platform): ClaudeCodeCheck {
  const command = installCommand(platform);
  return {
    ok: false,
    error: {
      kind: "missing",
      installCommand: command,
      message: `Claude Code is not installed, or cannot be run. Install it with \`${command}\`, sign in with \`claude\`, then check again.`,
    },
  };
}

/**
 * Find the user's Claude Code (on PATH, else in the default install folder) and check it is at least
 * `MIN_CLAUDE_CODE_VERSION`. Never throws.
 */
export async function checkClaudeCode(lookups: ClaudeCodeLookups = systemLookups()): Promise<ClaudeCodeCheck> {
  const { platform } = lookups;
  const win = platform === "win32";
  const defaultPath = pathsOf(platform).join(lookups.homedir, ".local", "bin", win ? "claude.exe" : "claude");
  const path = lookups.findOnPath() ?? (lookups.fileExists(defaultPath) ? defaultPath : undefined);
  if (!path) return missing(platform);

  let output: string;
  try {
    output = await lookups.execVersion(path);
  } catch {
    return missing(platform);
  }
  const version = /\d+(?:\.\d+)+/.exec(output)?.[0];
  if (!version || compareVersions(version, MIN_CLAUDE_CODE_VERSION) < 0) {
    const found = version ?? "unknown";
    return {
      ok: false,
      error: {
        kind: "outdated",
        found,
        minimum: MIN_CLAUDE_CODE_VERSION,
        message: `Claude Code ${found} is too old; version ${MIN_CLAUDE_CODE_VERSION} or newer is needed. Run \`claude update\`, then check again.`,
      },
    };
  }
  return { ok: true, path, version };
}

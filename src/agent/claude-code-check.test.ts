import { describe, expect, it } from "vitest";
import { checkClaudeCode, compareVersions, MIN_CLAUDE_CODE_VERSION, onPath, type ClaudeCodeLookups } from "./claude-code-check";
import { mkdtempSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

function lookups(overrides: Partial<ClaudeCodeLookups> = {}): ClaudeCodeLookups {
  return {
    platform: "linux",
    homedir: "/home/me",
    findOnPath: () => undefined,
    fileExists: () => false,
    execVersion: async () => `${MIN_CLAUDE_CODE_VERSION} (Claude Code)`,
    ...overrides,
  };
}

describe("compareVersions", () => {
  it("compares numerically, not as text", () => {
    expect(compareVersions("2.1.332", "2.1.332")).toBe(0);
    expect(compareVersions("2.1.1000", "2.1.332")).toBeGreaterThan(0);
    expect(compareVersions("2.0.999", "2.1.0")).toBeLessThan(0);
  });
});

describe("checking Claude Code", () => {
  it("uses the claude on PATH", async () => {
    const result = await checkClaudeCode(lookups({ findOnPath: () => "/usr/bin/claude" }));
    expect(result).toEqual({ ok: true, path: "/usr/bin/claude", version: MIN_CLAUDE_CODE_VERSION });
  });

  it("falls back to the default install folder", async () => {
    const result = await checkClaudeCode(lookups({ fileExists: (p) => p === "/home/me/.local/bin/claude" }));
    expect(result).toMatchObject({ ok: true, path: "/home/me/.local/bin/claude" });
  });

  it("looks for claude.exe in the user profile on Windows", async () => {
    const seen: string[] = [];
    const result = await checkClaudeCode(
      lookups({
        platform: "win32",
        homedir: "C:\\Users\\me",
        fileExists: (p) => {
          seen.push(p);
          return p.endsWith("claude.exe");
        },
      }),
    );
    expect(result).toMatchObject({ ok: true });
    expect(seen[0]).toBe("C:\\Users\\me\\.local\\bin\\claude.exe");
  });

  it("reports missing with the install command when not found", async () => {
    const result = await checkClaudeCode(lookups());
    expect(result).toMatchObject({ ok: false, error: { kind: "missing", installCommand: "curl -fsSL https://claude.ai/install.sh | bash" } });
  });

  it("gives the PowerShell install command on Windows", async () => {
    const result = await checkClaudeCode(lookups({ platform: "win32" }));
    expect(result).toMatchObject({ ok: false, error: { kind: "missing", installCommand: "irm https://claude.ai/install.ps1 | iex" } });
  });

  it("reports missing when the executable cannot run", async () => {
    const result = await checkClaudeCode(
      lookups({
        findOnPath: () => "/usr/bin/claude",
        execVersion: async () => {
          throw new Error("EACCES");
        },
      }),
    );
    expect(result).toMatchObject({ ok: false, error: { kind: "missing" } });
  });

  it("reports outdated with the version found and `claude update`", async () => {
    const result = await checkClaudeCode(lookups({ findOnPath: () => "/usr/bin/claude", execVersion: async () => "2.0.1 (Claude Code)" }));
    expect(result).toMatchObject({ ok: false, error: { kind: "outdated", found: "2.0.1", minimum: MIN_CLAUDE_CODE_VERSION } });
    if (!result.ok) {
      expect(result.error.message).toContain("claude update");
      expect(result.error.message).toContain("2.0.1");
    }
  });

  it("reports outdated when the version cannot be read", async () => {
    const result = await checkClaudeCode(lookups({ findOnPath: () => "/usr/bin/claude", execVersion: async () => "weird" }));
    expect(result).toMatchObject({ ok: false, error: { kind: "outdated" } });
  });

  it("accepts a newer version", async () => {
    const result = await checkClaudeCode(lookups({ findOnPath: () => "/usr/bin/claude", execVersion: async () => "9.0.0 (Claude Code)" }));
    expect(result).toMatchObject({ ok: true, version: "9.0.0" });
  });
});

describe("onPath", () => {
  // It looks at real files, so the PATH is the host's: a Windows folder (C:\...) cannot go in a colon-separated PATH.
  it("finds an executable file in a PATH folder", () => {
    const platform = process.platform;
    const dir = mkdtempSync(join(tmpdir(), "cc-"));
    const file = join(dir, platform === "win32" ? "claude.exe" : "claude");
    writeFileSync(file, "#!/bin/sh\n");
    chmodSync(file, 0o755);
    const nowhere = join(dir, "nonexistent");
    expect(onPath("claude", { PATH: [nowhere, dir].join(delimiter) }, platform)).toBe(file);
    expect(onPath("claude", { PATH: nowhere }, platform)).toBeUndefined();
  });
});

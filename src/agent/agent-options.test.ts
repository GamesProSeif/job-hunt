import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildAgentOptions } from "./agent-options";

afterEach(() => vi.unstubAllEnvs());

describe("agent options", () => {
  it("passes the executable path and the task's model", () => {
    const options = buildAgentOptions({ executablePath: "/usr/bin/claude", model: "claude-haiku-5-5" });
    expect(options).toMatchObject({ pathToClaudeCodeExecutable: "/usr/bin/claude", model: "claude-haiku-5-5", settingSources: [], persistSession: false });
  });

  it("lets the caller add its own options but not override the executable or model", () => {
    const options = buildAgentOptions({ executablePath: "/c", model: "claude-opus-5-5", extra: { maxTurns: 3, model: "other" } });
    expect(options.maxTurns).toBe(3);
    expect(options.model).toBe("claude-opus-5-5");
  });

  it("runs Claude Code in a working folder of its own in the app's data, not the folder the app runs from", () => {
    // The packaged app's working folder is its install folder: a Claude Code process started there would treat it as
    // its project, and keep it busy so an update could not replace it.
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "job-hunt-agent-"));
    vi.stubEnv("JOB_HUNT_DATA_DIR", dataDir);
    try {
      const options = buildAgentOptions({ executablePath: "/c", model: "claude-opus-5-5", extra: { cwd: "/elsewhere" } });
      expect(options.cwd).toBe(path.join(dataDir, "agent"));
      expect(fs.statSync(options.cwd!).isDirectory()).toBe(true);
    } finally {
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  });
});

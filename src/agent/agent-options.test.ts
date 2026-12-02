import { describe, expect, it } from "vitest";
import { buildAgentOptions } from "./agent-options";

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
});

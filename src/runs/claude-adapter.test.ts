import { describe, expect, it } from "vitest";
import { createClaudeEventAdapter } from "./claude-adapter";

const assistant = (...content: unknown[]) => ({ type: "assistant", message: { content } }) as never;
const user = (...content: unknown[]) => ({ type: "user", message: { content } }) as never;

describe("the Claude message adapter", () => {
  it("turns an assistant message into text, reasoning and tool call events, in order", () => {
    const adapt = createClaudeEventAdapter();

    const events = adapt(
      assistant(
        { type: "thinking", thinking: "Let me search." },
        { type: "text", text: "Searching HN." },
        { type: "tool_use", id: "t1", name: "WebSearch", input: { query: "ai engineer" } },
      ),
    );

    expect(events).toEqual([
      { type: "reasoning", text: "Let me search." },
      { type: "text", text: "Searching HN." },
      { type: "tool-call", id: "t1", name: "WebSearch", input: { query: "ai engineer" } },
    ]);
  });

  it("turns a tool result into an event naming the tool that was called", () => {
    const adapt = createClaudeEventAdapter();
    adapt(assistant({ type: "tool_use", id: "t1", name: "WebFetch", input: {} }));

    const events = adapt(
      user(
        { type: "tool_result", tool_use_id: "t1", content: [{ type: "text", text: "Page " }, { type: "text", text: "text" }] },
        { type: "tool_result", tool_use_id: "t2", content: "plain", is_error: true },
      ),
    );

    expect(events).toEqual([
      { type: "tool-result", id: "t1", name: "WebFetch", output: "Page text" },
      { type: "tool-result", id: "t2", output: "plain", isError: true },
    ]);
  });

  it("leaves out empty text and unknown blocks, and messages that carry nothing", () => {
    const adapt = createClaudeEventAdapter();

    expect(adapt(assistant({ type: "text", text: "  " }, { type: "redacted_thinking" }, { type: "image" }))).toEqual([]);
    expect(adapt({ type: "assistant" } as never)).toEqual([]);
    expect(adapt({ type: "result", subtype: "success" } as never)).toEqual([]);
    expect(adapt(user("a plain string prompt"))).toEqual([]);
  });

  it("skips the calls and results of tools the kind reports another way", () => {
    const adapt = createClaudeEventAdapter({ skipTool: (name) => name.startsWith("mcp__progress__") });

    const calls = adapt(
      assistant({ type: "tool_use", id: "p1", name: "mcp__progress__set_search_plan", input: { steps: ["a"] } }, { type: "tool_use", id: "w1", name: "WebSearch", input: {} }),
    );
    const results = adapt(user({ type: "tool_result", tool_use_id: "p1", content: "Plan recorded" }, { type: "tool_result", tool_use_id: "w1", content: "x" }));

    expect(calls.map((event) => event.type)).toEqual(["tool-call"]);
    expect(results).toEqual([{ type: "tool-result", id: "w1", name: "WebSearch", output: "x" }]);
  });
});

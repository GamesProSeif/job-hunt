import { describe, expect, it } from "vitest";
import { createClaudeAiAtsAgent, type AiAtsAgentInput } from "./claude-ai-ats-agent";
import { createMemoryTokenStore } from "@/agent/token-store";
import { MissingTokenError, type QueryFn } from "@/agent/claude-query";
import type { RunEventInput } from "@/runs/types";

const TOKEN = "sk-ant-oat01-secret-token";
const claude = { executablePath: "/usr/bin/claude", model: "claude-sonnet-5-5" };
const input: AiAtsAgentInput = { ...claude, jobDescription: "We need TypeScript.", cvText: "Jane Doe\nBuilt APIs in TypeScript", onEvent: () => {} };

/** A fake `query` that records its call and yields `messages`. */
function fakeQuery(messages: unknown[]): QueryFn & { calls: Parameters<QueryFn>[0][] } {
  const calls: Parameters<QueryFn>[0][] = [];
  const fn = (params: Parameters<QueryFn>[0]) => {
    calls.push(params);
    return (async function* () {
      yield* messages;
    })();
  };
  return Object.assign(fn as unknown as QueryFn, { calls });
}

const success = (structured: unknown, result = "") => ({ type: "result", subtype: "success", is_error: false, result, structured_output: structured });
const agentWith = (query: QueryFn, tokenStore = createMemoryTokenStore(TOKEN), env: Record<string, string | undefined> = {}) => createClaudeAiAtsAgent({ ...claude, query, tokenStore, env });

describe("the Claude AI ATS agent", () => {
  it("returns the agent's structured output", async () => {
    const output = { score: 80, matched: [], missing: [] };

    expect(await agentWith(fakeQuery([{ type: "assistant" }, success(output)]))(input)).toEqual(output);
  });

  it("reads JSON text when there is no structured output, and passes other text on for the run to reject", async () => {
    expect(await agentWith(fakeQuery([success(undefined, '{"score":5}')]))(input)).toEqual({ score: 5 });
    expect(await agentWith(fakeQuery([success(undefined, "I cannot tell.")]))(input)).toBe("I cannot tell.");
  });

  it("has no tools, no ask_user, and answers as structured output with the long-lived token", async () => {
    const query = fakeQuery([success({})]);

    await agentWith(query, createMemoryTokenStore(` ${TOKEN}\n`), { ANTHROPIC_API_KEY: "sk-ant-api", PATH: "/bin" })(input);

    const { options } = query.calls[0];
    expect(options?.tools).toEqual([]);
    expect(options?.allowedTools).toEqual([]);
    expect(options?.mcpServers).toBeUndefined();
    expect(options?.env).toEqual({ CLAUDE_CODE_OAUTH_TOKEN: TOKEN, PATH: "/bin" });
    expect(options?.outputFormat).toMatchObject({ type: "json_schema" });
    expect(JSON.stringify(options?.outputFormat)).toContain('"score"');
    expect(options).toMatchObject({ pathToClaudeCodeExecutable: "/usr/bin/claude", model: "claude-sonnet-5-5", persistSession: false });
  });

  it("gives the agent the job description and the CV text, and asks for a must-have weighted score", async () => {
    const query = fakeQuery([success({})]);

    await agentWith(query)(input);

    expect(query.calls[0].prompt).toContain("We need TypeScript.");
    expect(query.calls[0].prompt).toContain("Built APIs in TypeScript");
    const system = String(query.calls[0].options?.systemPrompt);
    expect(system).toMatch(/0 to 100/);
    expect(system).toMatch(/must-have/i);
    expect(system).toMatch(/nice-to-have/i);
    expect(system).toMatch(/exactly/);
  });

  it("records the agent's text and reasoning as run events", async () => {
    const events: RunEventInput[] = [];
    const query = fakeQuery([
      { type: "assistant", message: { content: [{ type: "thinking", thinking: "Listing requirements" }, { type: "text", text: "Done reading" }] } },
      success({}),
    ]);

    await agentWith(query)({ ...input, onEvent: (event) => events.push(event) });

    expect(events).toEqual([
      { type: "reasoning", text: "Listing requirements" },
      { type: "text", text: "Done reading" },
    ]);
  });

  it("fails without a token, and when the agent stops or ends without a result, never leaking the token", async () => {
    await expect(agentWith(fakeQuery([success({})]), createMemoryTokenStore())(input)).rejects.toBeInstanceOf(MissingTokenError);
    await expect(agentWith(fakeQuery([{ type: "result", subtype: "error_max_turns", errors: [`ran out with ${TOKEN}`] }]))(input)).rejects.toThrow(
      "The AI ATS agent stopped (error_max_turns): ran out with [token]",
    );
    await expect(agentWith(fakeQuery([]))(input)).rejects.toThrow("ended without a result");
  });

  it("stops when the run's signal aborts", async () => {
    const controller = new AbortController();
    const query: QueryFn = ({ options }) =>
      (async function* () {
        controller.abort();
        if (options?.abortController?.signal.aborted) throw new Error("aborted");
        yield success({}) as never;
      })();

    await expect(agentWith(query)({ ...input, signal: controller.signal })).rejects.toThrow("The AI ATS agent was stopped.");
  });
});

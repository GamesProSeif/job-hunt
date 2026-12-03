import { describe, expect, it } from "vitest";
import { MissingTokenError, type QueryFn } from "@/agent/claude-query";
import { createMemoryTokenStore } from "@/agent/token-store";
import { createClaudeSetupExtractionAgent, type SetupExtractionAgentInput, type SetupExtractionTools } from "./claude-setup-extraction-agent";

const TOKEN = "sk-ant-oat01-secret-token";
const claude = { executablePath: "/usr/bin/claude", model: "claude-opus-5-5" };
const tools: SetupExtractionTools = {
  ask: async () => ({ answers: [], skipped: [] }),
  checkProfile: async () => ({ ok: true, report: {} }),
  saveProfile: async () => ({ ok: true, report: {} }),
};
const input: SetupExtractionAgentInput = { ...claude, text: "Jane Doe", masterProfile: null, tools, priorAnswers: [], onEvent: () => {} };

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

const success = { type: "result", subtype: "success", is_error: false, result: "Done" };
const agentWith = (query: QueryFn, tokenStore = createMemoryTokenStore(TOKEN), env: Record<string, string | undefined> = {}) =>
  createClaudeSetupExtractionAgent({ ...claude, query, tokenStore, env });

describe("the Claude setup extraction agent", () => {
  it("runs with only the profile tools and ask_user, the task's model and the stored token", async () => {
    const query = fakeQuery([success]);

    await agentWith(query, createMemoryTokenStore(` ${TOKEN}\n`), { ANTHROPIC_API_KEY: "sk-ant-api", PATH: "/bin" })(input);

    const { options } = query.calls[0];
    expect(options?.tools).toEqual([]);
    expect(options?.allowedTools).toEqual(["mcp__profile__read_input", "mcp__profile__check_profile", "mcp__profile__save_profile", "mcp__ask__ask_user"]);
    expect(Object.keys(options?.mcpServers ?? {})).toEqual(["profile", "ask"]);
    expect(options?.env).toEqual({ CLAUDE_CODE_OAUTH_TOKEN: TOKEN, PATH: "/bin" });
    expect(options).toMatchObject({ pathToClaudeCodeExecutable: "/usr/bin/claude", model: "claude-opus-5-5", persistSession: false });
  });

  it("prompts with the rules: faithful, merge never remove, one ask_user call, save once at the end", async () => {
    const query = fakeQuery([success]);

    await agentWith(query)(input);

    const system = String(query.calls[0].options?.systemPrompt);
    expect(system).toMatch(/never invent/i);
    expect(system).toMatch(/never remove/i);
    expect(system).toMatch(/once only/);
    expect(system).toMatch(/missing or vague dates/);
    expect(system).toMatch(/conflict/);
    expect(query.calls[0].prompt).toContain("read_input");
  });

  it("puts the answers of earlier attempts in the prompt so nothing is asked twice", async () => {
    const query = fakeQuery([success]);

    await agentWith(query)({ ...input, priorAnswers: [{ text: "When did you leave Initech?", answer: "September 2025" }, { text: "Which databases?", answer: null }] });

    expect(query.calls[0].prompt).toContain("Answer: September 2025");
    expect(query.calls[0].prompt).toContain("do not ask it again");
  });

  it("refuses to run without a token, pointing to setup, and calls nothing", async () => {
    const query = fakeQuery([success]);

    await expect(agentWith(query, createMemoryTokenStore())(input)).rejects.toBeInstanceOf(MissingTokenError);
    expect(query.calls).toHaveLength(0);
  });

  it("fails with the reason when the agent stops or errors, without the token", async () => {
    await expect(agentWith(fakeQuery([{ type: "result", subtype: "error_max_turns", errors: [] }]))(input)).rejects.toThrow("stopped (error_max_turns)");
    await expect(agentWith(fakeQuery([{ type: "result", subtype: "success", is_error: true, result: `bad ${TOKEN}` }]))(input)).rejects.toThrow("bad [token]");
    await expect(agentWith(fakeQuery([]))(input)).rejects.toThrow("without a result");
  });

});

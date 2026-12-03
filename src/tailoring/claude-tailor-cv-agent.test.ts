import { describe, expect, it } from "vitest";
import { createMemoryTokenStore } from "@/agent/token-store";
import { MissingTokenError, type QueryFn } from "@/agent/claude-query";
import type { RunEventInput } from "@/runs/types";
import { createClaudeTailorCvAgent, type TailorCvAgentInput, type TailorCvTools } from "./claude-tailor-cv-agent";

const TOKEN = "sk-ant-oat01-secret-token";
const claude = { executablePath: "/usr/bin/claude", model: "claude-opus-5-5" };
const tools: TailorCvTools = {
  readContext: () => {
    throw new Error("unused");
  },
  ask: async () => ({ answers: [], skipped: [] }),
  checkDraft: async () => ({ ok: true, report: {} }),
  saveDraft: async () => ({ ok: true, report: {} }),
};
const input: TailorCvAgentInput = { ...claude, application: { id: 7, company: "Acme", position: "AI Engineer" }, tools, priorAnswers: [], onEvent: () => {} };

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
const agentWith = (query: QueryFn, tokenStore = createMemoryTokenStore(TOKEN), env: Record<string, string | undefined> = {}) => createClaudeTailorCvAgent({ ...claude, query, tokenStore, env });

describe("the Claude tailoring agent", () => {
  it("runs with only the tailoring tools and ask_user, the task's model and the long-lived token", async () => {
    const query = fakeQuery([success]);

    await agentWith(query, createMemoryTokenStore(` ${TOKEN}\n`), { ANTHROPIC_API_KEY: "sk-ant-api", PATH: "/bin" })(input);

    const { options } = query.calls[0];
    expect(options?.tools).toEqual([]);
    expect(options?.allowedTools).toEqual(["mcp__tailor__read_context", "mcp__tailor__check_draft", "mcp__tailor__save_cv", "mcp__ask__ask_user"]);
    expect(Object.keys(options?.mcpServers ?? {})).toEqual(["tailor", "ask"]);
    expect(options?.env).toEqual({ CLAUDE_CODE_OAUTH_TOKEN: TOKEN, PATH: "/bin" });
    expect(options).toMatchObject({ pathToClaudeCodeExecutable: "/usr/bin/claude", model: "claude-opus-5-5", persistSession: false });
  });

  it("prompts with the skill's rules: grounded, page limit, ask once before the first draft", async () => {
    const query = fakeQuery([success]);

    await agentWith(query)(input);

    const system = String(query.calls[0].options?.systemPrompt);
    expect(system).toMatch(/Select/);
    expect(system).toMatch(/Reorder/);
    expect(system).toMatch(/Rephrase/);
    expect(system).toMatch(/Emphasise/);
    expect(system).toMatch(/page limit/i);
    expect(system).toMatch(/once, before the first draft/);
    expect(system).toMatch(/covered/);
    expect(system).toMatch(/gap/);
    expect(query.calls[0].prompt).toContain("AI Engineer at Acme");
  });

  it("puts the answers of earlier attempts in the prompt so nothing is asked twice", async () => {
    const query = fakeQuery([success]);

    await agentWith(query)({ ...input, priorAnswers: [{ text: "Have you used Docker?", answer: "Yes, at Initech" }, { text: "Rust?", answer: null }] });

    expect(query.calls[0].prompt).toContain("Question: Have you used Docker?");
    expect(query.calls[0].prompt).toContain("Answer: Yes, at Initech");
    expect(query.calls[0].prompt).toContain("do not ask it again");
  });

  it("records the agent's text and reasoning as run events", async () => {
    const events: RunEventInput[] = [];
    const query = fakeQuery([
      { type: "assistant", message: { content: [{ type: "thinking", thinking: "Sorting requirements" }, { type: "text", text: "Drafting" }] } },
      success,
    ]);

    await agentWith(query)({ ...input, onEvent: (event) => events.push(event) });

    expect(events).toEqual([
      { type: "reasoning", text: "Sorting requirements" },
      { type: "text", text: "Drafting" },
    ]);
  });

  it("fails without the token, and never puts the token in an error", async () => {
    await expect(agentWith(fakeQuery([success]), createMemoryTokenStore())(input)).rejects.toBeInstanceOf(MissingTokenError);

    const leaking = fakeQuery([{ type: "result", subtype: "error_during_execution", errors: [`auth failed for ${TOKEN}`] }]);
    const error = await agentWith(leaking)(input).catch((e: Error) => e);
    expect((error as Error).message).toContain("error_during_execution");
    expect((error as Error).message).not.toContain(TOKEN);
  });

  it("fails when the agent stops without a successful result, or never reports one", async () => {
    await expect(agentWith(fakeQuery([{ type: "result", subtype: "error_max_turns" }]))(input)).rejects.toThrow("stopped (error_max_turns)");
    await expect(agentWith(fakeQuery([{ type: "result", subtype: "success", is_error: true, result: "boom" }]))(input)).rejects.toThrow("failed: boom");
    await expect(agentWith(fakeQuery([]))(input)).rejects.toThrow("ended without a result");
  });

  it("stops the query when the run's signal aborts", async () => {
    const controller = new AbortController();
    let captured: AbortController | undefined;
    const query: QueryFn = ({ options }) => {
      captured = options?.abortController;
      return (async function* () {
        controller.abort();
        yield { type: "assistant", message: { content: [] } } as never;
        throw new Error("aborted");
      })();
    };

    await expect(agentWith(query)({ ...input, signal: controller.signal })).rejects.toThrow("The tailoring agent was stopped.");
    expect(captured?.signal.aborted).toBe(true);
  });
});

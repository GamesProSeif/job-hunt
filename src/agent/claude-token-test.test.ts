import { describe, expect, it } from "vitest";
import type { QueryFn } from "./claude-query";
import { testClaudeToken } from "./claude-token-test";
import { createMemoryTokenStore } from "./token-store";

const TOKEN = "sk-ant-oat01-secret-token";
const claude = { executablePath: "/usr/bin/claude" };

function fakeQuery(messages: unknown[] | (() => never)): QueryFn & { calls: Parameters<QueryFn>[0][] } {
  const calls: Parameters<QueryFn>[0][] = [];
  const fn = (params: Parameters<QueryFn>[0]) => {
    calls.push(params);
    if (typeof messages === "function") messages();
    return (async function* () {
      yield* messages as unknown[];
    })();
  };
  return Object.assign(fn as unknown as QueryFn, { calls });
}

const success = { type: "result", subtype: "success", is_error: false, result: "OK" };

describe("the Claude token test call", () => {
  it("is a minimal one-shot Haiku prompt with no tools, signed in with the stored token", async () => {
    const query = fakeQuery([success]);

    const result = await testClaudeToken({ ...claude, query, tokenStore: createMemoryTokenStore(` ${TOKEN}\n`), env: { ANTHROPIC_API_KEY: "x", PATH: "/bin" } });

    expect(result).toEqual({ ok: true });
    const { options } = query.calls[0];
    expect(options).toMatchObject({ model: "claude-haiku-5-5", maxTurns: 1, tools: [], persistSession: false, pathToClaudeCodeExecutable: "/usr/bin/claude" });
    expect(options?.env).toEqual({ CLAUDE_CODE_OAUTH_TOKEN: TOKEN, PATH: "/bin" });
  });

  it("fails without calling Claude when there is no token", async () => {
    const query = fakeQuery([success]);

    const result = await testClaudeToken({ ...claude, query, tokenStore: createMemoryTokenStore() });

    expect(result.ok).toBe(false);
    expect(query.calls).toHaveLength(0);
  });

  it("fails with the reason when Claude reports an error, and the message never holds the token", async () => {
    const query = fakeQuery([{ type: "result", subtype: "success", is_error: true, result: `Invalid bearer ${TOKEN}` }]);

    const result = await testClaudeToken({ ...claude, query, tokenStore: createMemoryTokenStore(TOKEN) });

    expect(result).toMatchObject({ ok: false });
    const message = (result as { message: string }).message;
    expect(message).toContain("Invalid bearer");
    expect(message).not.toContain(TOKEN);
  });

  it("fails when the call throws, without the token in the message", async () => {
    const query = fakeQuery(() => {
      throw new Error(`spawn failed with ${TOKEN}`);
    });

    const result = await testClaudeToken({ ...claude, query, tokenStore: createMemoryTokenStore(TOKEN) });

    expect(result).toEqual({ ok: false, message: expect.stringContaining("spawn failed") });
    expect(JSON.stringify(result)).not.toContain(TOKEN);
  });

  it("fails when Claude ends without a result", async () => {
    const result = await testClaudeToken({ ...claude, query: fakeQuery([]), tokenStore: createMemoryTokenStore(TOKEN) });

    expect(result.ok).toBe(false);
  });
});

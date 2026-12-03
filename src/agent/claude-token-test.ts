import type { Options } from "@anthropic-ai/claude-agent-sdk";
import { buildAgentOptions } from "./agent-options";
import { agentEnv, maskToken, sdkQuery, type QueryFn } from "./claude-query";
import { getTokenStore, type TokenStore } from "./token-store";

/** The model the test call uses: the cheapest one. */
const TEST_MODEL = "claude-haiku-5-5";

/** Whether the saved token signs in; `message` says why not, and never holds the token. */
export type TokenTestResult = { ok: true } | { ok: false; message: string };

/**
 * The setup's test call: a minimal one-shot Haiku prompt with no tools, signed in with the token in the token store.
 * It is not stored as an agent run. Never throws.
 */
export async function testClaudeToken({
  executablePath,
  tokenStore = getTokenStore(),
  query,
  env = process.env,
}: {
  /** The user's Claude Code, from `checkClaudeCode`. */
  executablePath: string;
  tokenStore?: TokenStore;
  query?: QueryFn;
  env?: Record<string, string | undefined>;
}): Promise<TokenTestResult> {
  const token = tokenStore.get()?.trim();
  if (!token) return { ok: false, message: "There is no token to test." };
  const options: Options = buildAgentOptions({
    executablePath,
    model: TEST_MODEL,
    extra: { tools: [], maxTurns: 1, env: agentEnv(env, token), abortController: new AbortController() },
  });
  const timer = setTimeout(() => options.abortController?.abort(), 60_000);
  try {
    const messages = query ? query({ prompt: "Reply with the single word OK.", options }) : await sdkQuery({ prompt: "Reply with the single word OK.", options });
    for await (const message of messages) {
      if (message.type !== "result") continue;
      if (message.subtype === "success" && !message.is_error) return { ok: true };
      const reason = message.subtype === "success" ? message.result : `the call stopped (${message.subtype})`;
      return { ok: false, message: maskToken(`Claude did not accept the token: ${reason}`, token) };
    }
    return { ok: false, message: "Claude ended without an answer." };
  } catch (error) {
    // No `cause`: the original error may carry the token.
    const reason = options.abortController?.signal.aborted ? "the call timed out" : error instanceof Error ? error.message : String(error);
    return { ok: false, message: maskToken(`The test call failed: ${reason}`, token) };
  } finally {
    clearTimeout(timer);
  }
}

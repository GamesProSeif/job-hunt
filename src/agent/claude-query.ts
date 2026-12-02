import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";

/** The Agent SDK's `query`, as an agent calls it; injected in tests so they run without the network. */
export type QueryFn = (params: { prompt: string; options?: Options }) => AsyncIterable<SDKMessage>;

/** `CLAUDE_CODE_OAUTH_TOKEN` is not set, so the agent cannot sign in. */
export class MissingTokenError extends Error {
  constructor() {
    super(
      "CLAUDE_CODE_OAUTH_TOKEN is not set. Run `claude setup-token`, put the token in .env.local as " +
        "CLAUDE_CODE_OAUTH_TOKEN=..., and restart the app.",
    );
    this.name = "MissingTokenError";
  }
}

/** The variables the Claude Code process gets: the token, and no API key that would take precedence over it. */
export function agentEnv(env: Record<string, string | undefined>, token: string): Record<string, string | undefined> {
  const agentVariables: Record<string, string | undefined> = { ...env, CLAUDE_CODE_OAUTH_TOKEN: token };
  delete agentVariables.ANTHROPIC_API_KEY;
  delete agentVariables.ANTHROPIC_AUTH_TOKEN;
  return agentVariables;
}

/** `message` with every occurrence of the token masked, so it can be stored and shown. */
export function maskToken(message: string, token: string): string {
  return message.split(token).join("[token]");
}

/** The real SDK `query`, loaded on first use. */
export async function sdkQuery(params: Parameters<QueryFn>[0]): Promise<AsyncIterable<SDKMessage>> {
  const { query } = await import("@anthropic-ai/claude-agent-sdk");
  return query(params);
}

/** The agent's answer as JSON when it is JSON, else as the text, which the run kind reports as unusable. */
export function parsedOrText(result: string): unknown {
  try {
    return JSON.parse(result);
  } catch {
    return result;
  }
}

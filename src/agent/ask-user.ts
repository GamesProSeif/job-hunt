import type { Options } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import type { AskQuestion, AskResult } from "@/runs/questions";

/** The in-process MCP server that carries the tool, and the tool's name as the agent (and `allowedTools`) sees it. */
export const ASK_USER_SERVER = "ask";
export const ASK_USER_TOOL = `mcp__${ASK_USER_SERVER}__ask_user`;

const MAX_QUESTIONS = 8;

/** The tool's input as a zod raw shape for the SDK's `tool()`: a batch of questions. Shared by every agent kind. */
export const ASK_USER_INPUT = {
  questions: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(40).describe("A short id for the question, unique within this call (e.g. 'salary')."),
        text: z.string().trim().min(1).max(500).describe("The question, phrased so it can be answered in a sentence."),
        hint: z.string().trim().max(300).optional().describe("Why you ask, or what a good answer looks like."),
        suggestions: z.array(z.string().trim().min(1).max(100)).max(6).optional().describe("Likely answers the user can pick."),
      }),
    )
    .min(1)
    .max(MAX_QUESTIONS)
    .describe("Everything you need to know, as one batch."),
};

/** The tool's description for the agent. */
export const ASK_USER_DESCRIPTION =
  "Ask the user questions and wait for their answers. Use it only when you cannot continue well without their input; " +
  "ask everything you need in one batch rather than one call per question. The user may leave a question blank to skip it: " +
  "skipped questions come back in `skipped`, and you must continue with a reasonable assumption instead of asking again.";

export type AskUserInput = { questions: AskQuestion[] };

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };
const toolText = (text: string, isError = false): ToolResult => ({ content: [{ type: "text", text }], ...(isError && { isError }) });

/** What the agent reads back: the answers by question id, and the ids the user skipped. */
export function formatAskResult(result: AskResult): string {
  return JSON.stringify({ answers: result.answers, skipped: result.skipped });
}

/**
 * The `ask_user` tool's handler: asks through `ask` (the run's `ctx.ask`, which pauses the run) and gives the agent the
 * answers. A stopped run (cancelled or out of time) turns into a tool error the agent never gets to read.
 */
export function askUserHandler(ask: (questions: AskQuestion[]) => Promise<AskResult>) {
  return async ({ questions }: AskUserInput): Promise<ToolResult> => {
    try {
      return toolText(formatAskResult(await ask(questions)));
    } catch (error) {
      return toolText(error instanceof Error ? error.message : String(error), true);
    }
  };
}

/** The in-process MCP server that gives an agent the `ask_user` tool. Pass it in `mcpServers` and list `ASK_USER_TOOL` in `allowedTools`. */
export async function askUserServer(ask: (questions: AskQuestion[]) => Promise<AskResult>): Promise<NonNullable<Options["mcpServers"]>[string]> {
  const { createSdkMcpServer, tool } = await import("@anthropic-ai/claude-agent-sdk");
  return createSdkMcpServer({
    name: ASK_USER_SERVER,
    tools: [tool("ask_user", ASK_USER_DESCRIPTION, ASK_USER_INPUT, askUserHandler(ask))],
  });
}

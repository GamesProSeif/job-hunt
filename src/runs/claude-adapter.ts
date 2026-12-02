import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import type { RunEventInput } from "./types";

type Block = { type?: string; text?: string; thinking?: string; id?: string; name?: string; input?: unknown; tool_use_id?: string; content?: unknown; is_error?: boolean };

/** The text of a tool result's content, which is a string or a list of blocks. */
function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((block: Block) => (block?.type === "text" && typeof block.text === "string" ? block.text : "")).join("");
}

function blocksOf(message: SDKMessage): Block[] {
  const content = (message as { message?: { content?: unknown } }).message?.content;
  return Array.isArray(content) ? content : [];
}

/**
 * Maps Claude Agent SDK messages to run events: the agent's text and thinking, its tool calls, and their results. A
 * run kind uses one per run (it remembers which tool each call was, to name its result) and feeds it every message the
 * SDK yields. `skipTool` leaves out the calls and results of tools the kind reports in its own events instead (such
 * as a plan tool that becomes a `plan` event). Everything else about a message, including the final result, is the
 * kind's to handle.
 */
export function createClaudeEventAdapter({ skipTool = () => false }: { skipTool?: (toolName: string) => boolean } = {}) {
  const tools = new Map<string, { name: string; skipped: boolean }>();

  return (message: SDKMessage): RunEventInput[] => {
    const events: RunEventInput[] = [];
    if (message.type === "assistant") {
      for (const block of blocksOf(message)) {
        if (block.type === "text" && block.text?.trim()) events.push({ type: "text", text: block.text });
        else if (block.type === "thinking" && block.thinking?.trim()) events.push({ type: "reasoning", text: block.thinking });
        else if (block.type === "tool_use" && block.id && block.name) {
          const skipped = skipTool(block.name);
          tools.set(block.id, { name: block.name, skipped });
          if (!skipped) events.push({ type: "tool-call", id: block.id, name: block.name, input: block.input ?? {} });
        }
      }
    } else if (message.type === "user") {
      for (const block of blocksOf(message)) {
        if (block.type !== "tool_result" || !block.tool_use_id) continue;
        const tool = tools.get(block.tool_use_id);
        if (tool?.skipped) continue;
        events.push({
          type: "tool-result",
          id: block.tool_use_id,
          ...(tool && { name: tool.name }),
          output: resultText(block.content),
          ...(block.is_error && { isError: true }),
        });
      }
    }
    return events;
  };
}

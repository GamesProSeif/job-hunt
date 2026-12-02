import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import type { LeadsAgentEvent } from "./progress";
import type { LeadsAgent, LeadsAgentInput } from "./runs";
import { targetLabel, type LocationTarget } from "./locations";
import { LEADS_OUTPUT_JSON_SCHEMA } from "./schema";
import { buildAgentOptions } from "@/agent/agent-options";
import { checkClaudeCode, type ClaudeCodeCheck, type ClaudeCodeError } from "@/agent/claude-code-check";
import { getTaskModel } from "@/agent/task-models";
import type { Db } from "@/db/client";

/** The Agent SDK's `query`, as the agent calls it; injected in tests so they run without the network. */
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

const TIMEOUT_MS = 20 * 60 * 1000;
const MAX_TURNS = 60;
const WEB_TOOLS = ["WebSearch", "WebFetch"];
const PROGRESS_SERVER = "progress";
const PROGRESS_TOOLS = [`mcp__${PROGRESS_SERVER}__set_search_plan`, `mcp__${PROGRESS_SERVER}__complete_step`];
const MAX_PLAN_STEPS = 15;
const MAX_DETAIL_LENGTH = 80;

const SYSTEM_PROMPT = `You find job leads for one job seeker. Search the web for currently open roles that fit their CV and search preferences and match one of their location targets, then return them as structured output.

The seeker's location targets are numbered from 0 in their order of preference. Choose where to search by the kind of target:
- Remote targets: remote job boards, Hacker News "Who is hiring" threads, Wellfound and company career pages.
- Country targets: that country's main job boards, and LinkedIn searches filtered to the country.
- City targets: LinkedIn and local searches for the city. A city target covers the city and its metropolitan area or other names for it, not separate nearby cities.
A country or city target accepts the work modes it names (on-site, hybrid or both); a remote target accepts only roles that are fully remote and open to the places it names.
Open postings to confirm they are live and match a target.

Return only roles you found a real posting for. For each lead give:
- company and role as the posting names them
- postingUrl: the posting's own URL (https), not a search results page
- location: where the role is, as the posting states it (e.g. "Dubai, UAE", "Remote, Europe")
- workMode: "remote", "hybrid" or "on-site"
- targetIndex: the number of the first target, in list order, that the lead matches
- salary: as advertised (e.g. "$90k-$120k"); leave it out when the posting gives none, never guess
- fitScore: 0-100, how well the role fits the CV and preferences
- rationale: one or two sentences on why it fits, and any concern (time zone, seniority, stack)
- source: where you found it (e.g. "Wellfound", "HN Who is hiring (November 2026)", "Company site")

Report your progress so the seeker can see how far you have got:
- Before searching, call set_search_plan with the steps you will take, one per source or search angle (4-10 steps). The plan must cover every target with at least one step. If you change course, call it again with the full revised plan.
- Each time you finish a step, call complete_step with its number (0 for the first step). Complete every step before giving your answer.

Leave out companies the seeker excluded. A target may have a minimum salary, per year or per month: when a lead's salary is given and is below the minimum of the target it matches, leave the lead out, converting currency and pay period yourself (a monthly pay is twelve times that a year); keep leads whose salary is not given. Time-zone overlap with the seeker's working hours is required only for leads that match a remote target. Aim for 10-25 good leads; fewer good leads beat many weak ones.`;

function joined(items: string[]): string {
  return items.length ? items.join("; ") : "none";
}

/** A target as listed in the prompt: "<number>. <label>", with its minimum when it has one. */
function targetLine(target: LocationTarget, index: number): string {
  const minimum = target.minSalary
    ? ` (minimum ${target.minSalary.amount.toLocaleString("en-US")} ${target.minSalary.currency} a ${target.minSalary.period === "month" ? "month" : "year"})`
    : "";
  return `${index}. ${targetLabel(target)}${minimum}`;
}

function buildPrompt({ cv, preferences, dismissed }: LeadsAgentInput): string {
  const targets = preferences.locationTargets.map(targetLine).join("\n");
  const hasRemote = preferences.locationTargets.some((target) => target.kind === "remote");
  const timezone = hasRemote ? `- My time zone: ${preferences.timezone} (roles matched to remote targets need reasonable working-hours overlap)\n` : "";
  return `Find job leads for me.

Search preferences:
- Target roles: ${joined(preferences.targetRoles)}
${timezone}- Excluded companies: ${joined(preferences.excludedCompanies)}

My location targets, most preferred first (a lead's targetIndex is its number here):
${targets}

Leads I dismissed (don't return these roles again): ${joined(dismissed.map((lead) => `${lead.company}: ${lead.role} (${lead.postingUrl})`))}

My CV, as JSON:
${JSON.stringify(cv, null, 2)}`;
}

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };
const toolText = (text: string, isError = false): ToolResult => ({ content: [{ type: "text", text }], ...(isError && { isError }) });

/** The progress tools' input shapes, as zod raw shapes for the SDK's `tool()`. */
const PLAN_INPUT = { steps: z.array(z.string().trim().min(1).max(120)).min(1).max(MAX_PLAN_STEPS) };
const STEP_INPUT = { step: z.number().int().min(0) };

/**
 * The tools the agent reports its progress with, as plain handlers (wrapped as SDK tools in `runQuery`). Each turns
 * a call into a `LeadsAgentEvent`.
 */
export function progressToolHandlers(onEvent: (event: LeadsAgentEvent) => void) {
  let planLength = 0;
  return {
    setSearchPlan: async ({ steps }: { steps: string[] }): Promise<ToolResult> => {
      planLength = steps.length;
      onEvent({ type: "plan", steps });
      return toolText(`Plan recorded: ${steps.length} steps, numbered 0 to ${steps.length - 1}.`);
    },
    completeStep: async ({ step }: { step: number }): Promise<ToolResult> => {
      if (step >= planLength) return toolText(`There is no step ${step}; the plan has steps 0 to ${planLength - 1}.`, true);
      onEvent({ type: "step-done", step });
      return toolText(`Step ${step} marked done.`);
    },
  };
}

function truncated(text: string): string {
  const oneLine = text.replace(/\s+/g, " ").trim();
  return oneLine.length > MAX_DETAIL_LENGTH ? `${oneLine.slice(0, MAX_DETAIL_LENGTH - 1)}…` : oneLine;
}

function hostOf(url: unknown): string | null {
  if (typeof url !== "string") return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** The web searches and page reads in an assistant message, as activity events. */
export function activityEvents(message: SDKMessage): LeadsAgentEvent[] {
  if (message.type !== "assistant" || !Array.isArray(message.message?.content)) return [];
  const events: LeadsAgentEvent[] = [];
  for (const block of message.message.content) {
    if (block.type !== "tool_use") continue;
    const input = (block.input ?? {}) as Record<string, unknown>;
    if (block.name === "WebSearch" && typeof input.query === "string") {
      events.push({ type: "activity", kind: "search", detail: truncated(input.query) });
    } else if (block.name === "WebFetch") {
      const host = hostOf(input.url);
      if (host) events.push({ type: "activity", kind: "fetch", detail: host });
    }
  }
  return events;
}

/** The variables the Claude Code process gets: the token, and no API key that would take precedence over it. */
function agentEnv(env: Record<string, string | undefined>, token: string): Record<string, string | undefined> {
  const agentVariables: Record<string, string | undefined> = { ...env, CLAUDE_CODE_OAUTH_TOKEN: token };
  delete agentVariables.ANTHROPIC_API_KEY;
  delete agentVariables.ANTHROPIC_AUTH_TOKEN;
  return agentVariables;
}

/** `message` with every occurrence of the token masked, so it can be stored and shown. */
function maskToken(message: string, token: string): string {
  return message.split(token).join("[token]");
}

/** The in-process MCP server that gives the agent its progress tools. */
async function progressServer(onEvent: (event: LeadsAgentEvent) => void): Promise<NonNullable<Options["mcpServers"]>[string]> {
  const { createSdkMcpServer, tool } = await import("@anthropic-ai/claude-agent-sdk");
  const handlers = progressToolHandlers(onEvent);
  return createSdkMcpServer({
    name: PROGRESS_SERVER,
    tools: [
      tool("set_search_plan", "Record the steps of your search plan, in order, before you start searching.", PLAN_INPUT, handlers.setSearchPlan),
      tool("complete_step", "Mark a step of your search plan as done, by its number (0 for the first).", STEP_INPUT, handlers.completeStep),
    ],
  });
}

async function sdkQuery(params: Parameters<QueryFn>[0]): Promise<AsyncIterable<SDKMessage>> {
  const { query } = await import("@anthropic-ai/claude-agent-sdk");
  return query(params);
}

/** The agent's answer as JSON when it is JSON, else as the text, which the leads run reports as unusable. */
function parsedOrText(result: string): unknown {
  try {
    return JSON.parse(result);
  } catch {
    return result;
  }
}

/** Run the agent and return its structured output; throws when it stops without a successful result. */
async function runQuery(
  query: QueryFn | undefined,
  prompt: string,
  options: Options,
  onEvent: (event: LeadsAgentEvent) => void,
): Promise<unknown> {
  const messages = query ? query({ prompt, options }) : await sdkQuery({ prompt, options });
  for await (const message of messages) {
    for (const event of activityEvents(message)) onEvent(event);
    if (message.type !== "result") continue;
    if (message.subtype === "success") {
      if (message.is_error) throw new Error(`The leads agent failed: ${message.result}`);
      return message.structured_output ?? parsedOrText(message.result);
    }
    const errors = message.errors?.length ? `: ${message.errors.join("; ")}` : "";
    throw new Error(`The leads agent stopped (${message.subtype})${errors}`);
  }
  throw new Error("The leads agent ended without a result.");
}

/**
 * The leads agent on the Claude Agent SDK: Claude with web search and fetch, plus tools to report its progress, signed in with the long-lived
 * token from `claude setup-token` (`CLAUDE_CODE_OAUTH_TOKEN` in `env`). Its errors never include the token.
 */
export function createClaudeLeadsAgent({
  executablePath,
  model,
  query,
  env = process.env,
}: {
  /** The user's Claude Code, from `checkClaudeCode`. */
  executablePath: string;
  /** The lead search task's model (`getTaskModel`). */
  model: string;
  query?: QueryFn;
  env?: Record<string, string | undefined>;
}): LeadsAgent {
  return async (input) => {
    const token = env.CLAUDE_CODE_OAUTH_TOKEN?.trim();
    if (!token) throw new MissingTokenError();
    const options: Options = buildAgentOptions({
      executablePath,
      model,
      extra: {
        systemPrompt: SYSTEM_PROMPT,
        tools: WEB_TOOLS,
        mcpServers: { [PROGRESS_SERVER]: await progressServer(input.onEvent) },
        allowedTools: [...WEB_TOOLS, ...PROGRESS_TOOLS],
        permissionMode: "dontAsk",
        maxTurns: MAX_TURNS,
        outputFormat: { type: "json_schema", schema: LEADS_OUTPUT_JSON_SCHEMA },
        env: agentEnv(env, token),
        abortController: new AbortController(),
      },
    });
    const timeout = setTimeout(() => options.abortController?.abort(), TIMEOUT_MS);
    try {
      return await runQuery(query, buildPrompt(input), options, input.onEvent);
    } catch (error) {
      if (options.abortController?.signal.aborted) {
        throw new Error(`The leads agent did not finish within ${Math.round(TIMEOUT_MS / 60_000)} minutes.`);
      }
      // No `cause`: the original error may carry the token.
      throw new Error(maskToken(error instanceof Error ? error.message : String(error), token));
    } finally {
      clearTimeout(timeout);
    }
  };
}

/**
 * Check the user's Claude Code and build the leads agent with it and the lead search task's model. Called when a
 * search is requested, and again when a queued search leaves the queue; on failure the typed error says what to do.
 */
export async function prepareLeadsAgent(
  db: Db,
  {
    check = checkClaudeCode,
    env,
    query,
  }: { check?: () => Promise<ClaudeCodeCheck>; env?: Record<string, string | undefined>; query?: QueryFn } = {},
): Promise<{ ok: true; agent: LeadsAgent } | { ok: false; error: ClaudeCodeError }> {
  const claudeCode = await check();
  if (!claudeCode.ok) return claudeCode;
  const model = getTaskModel(db, "lead-search");
  return { ok: true, agent: createClaudeLeadsAgent({ executablePath: claudeCode.path, model, env, query }) };
}

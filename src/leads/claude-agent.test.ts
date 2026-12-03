import { describe, expect, it } from "vitest";
import { sampleCv } from "@/cv/test-fixtures";
import { parseCv } from "@/cv/schema";
import { createMemoryTokenStore } from "@/agent/token-store";
import { DEFAULT_SEARCH_PREFERENCES } from "./preferences";
import { createClaudeLeadsAgent, MissingTokenError, progressToolHandlers, type QueryFn } from "./claude-agent";
import type { RunEventInput } from "@/runs/types";

const parsedCv = parseCv(sampleCv);
if (!parsedCv.success) throw new Error("sample CV is invalid");
const input = {
  cv: parsedCv.cv,
  preferences: {
    ...DEFAULT_SEARCH_PREFERENCES,
    targetRoles: ["Full-Stack Engineer (AI / LLM Applications)"],
    locationTargets: [
      { kind: "remote" as const, worldwide: true, regions: [], countries: [], minSalary: { amount: 60000, currency: "USD", period: "year" as const } },
      { kind: "country" as const, country: "DE" as const, workModes: ["on-site" as const, "hybrid" as const] },
      { kind: "city" as const, country: "EG" as const, city: "Cairo", workModes: ["hybrid" as const], minSalary: { amount: 25000, currency: "EGP", period: "month" as const } },
    ],
    timezone: "Europe/Berlin",
    excludedCompanies: ["Globex"],
  },
  dismissed: [{ company: "Initech", role: "Prompt Engineer", postingUrl: "https://initech.example/jobs/7" }],
  executablePath: "/usr/bin/claude",
  model: "claude-sonnet-5-5",
  onEvent: () => {},
  ask: async () => ({ answers: [], skipped: [] }),
  priorAnswers: [],
};
const TOKEN = "sk-ant-oat01-secret-token";
const claude = { executablePath: "/usr/bin/claude", model: "claude-sonnet-5-5" };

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

const success = (structured: unknown) => ({ type: "result", subtype: "success", is_error: false, result: "", structured_output: structured });

describe("the Claude leads agent", () => {
  it("returns the agent's structured output", async () => {
    const query = fakeQuery([{ type: "assistant" }, success({ leads: [{ company: "Acme" }] })]);

    const output = await createClaudeLeadsAgent({ ...claude, query, tokenStore: createMemoryTokenStore(TOKEN) })(input);

    expect(output).toEqual({ leads: [{ company: "Acme" }] });
  });

  it("searches the web only, with the long-lived token and no API key", async () => {
    const query = fakeQuery([success({ leads: [] })]);

    await createClaudeLeadsAgent({ ...claude, query, tokenStore: createMemoryTokenStore(` ${TOKEN}\n`), env: { ANTHROPIC_API_KEY: "sk-ant-api", PATH: "/bin" } })(input);

    const { options } = query.calls[0];
    expect(options?.tools).toEqual(["WebSearch", "WebFetch"]);
    expect(options?.allowedTools).toEqual(["WebSearch", "WebFetch", "mcp__progress__set_search_plan", "mcp__progress__complete_step", "mcp__ask__ask_user"]);
    expect(Object.keys(options?.mcpServers ?? {})).toEqual(["progress", "ask"]);
    expect(options?.env).toEqual({ CLAUDE_CODE_OAUTH_TOKEN: TOKEN, PATH: "/bin" });
    expect(options?.outputFormat?.type).toBe("json_schema");
  });

  it("runs the given Claude Code with the task's model", async () => {
    const query = fakeQuery([success({ leads: [] })]);

    await createClaudeLeadsAgent({ ...claude, query, tokenStore: createMemoryTokenStore(TOKEN), executablePath: "/opt/claude", model: "claude-haiku-5-5" })(input);

    expect(query.calls[0].options).toMatchObject({ pathToClaudeCodeExecutable: "/opt/claude", model: "claude-haiku-5-5" });
  });

  it("gives the agent the CV, every search preference and the leads the user dismissed", async () => {
    const query = fakeQuery([success({ leads: [] })]);

    await createClaudeLeadsAgent({ ...claude, query, tokenStore: createMemoryTokenStore(TOKEN) })(input);

    const { prompt } = query.calls[0];
    for (const text of ["Full-Stack Engineer (AI / LLM Applications)", "Europe/Berlin", "Globex", input.cv.header.name, "Initech: Prompt Engineer (https://initech.example/jobs/7)"]) {
      expect(prompt).toContain(text);
    }
  });

  it("lists the location targets in order, numbered from 0, with their labels and minimums", async () => {
    const query = fakeQuery([success({ leads: [] })]);

    await createClaudeLeadsAgent({ ...claude, query, tokenStore: createMemoryTokenStore(TOKEN) })(input);

    const { prompt } = query.calls[0];
    expect(prompt).toContain("0. Remote · Worldwide (minimum 60,000 USD a year)");
    expect(prompt).toContain("1. On-site/Hybrid · Germany\n");
    expect(prompt).toContain("2. Hybrid · Cairo, Egypt (minimum 25,000 EGP a month)");
    expect(prompt.indexOf("0. Remote")).toBeLessThan(prompt.indexOf("1. On-site/Hybrid"));
    expect(prompt.indexOf("1. On-site/Hybrid")).toBeLessThan(prompt.indexOf("2. Hybrid"));
  });

  it("chooses sources by target kind, with no region-specific boards", async () => {
    const query = fakeQuery([success({ leads: [] })]);

    await createClaudeLeadsAgent({ ...claude, query, tokenStore: createMemoryTokenStore(TOKEN) })(input);

    const system = String(query.calls[0].options?.systemPrompt);
    for (const text of ["Who is hiring", "Wellfound", "career pages", "main job boards", "LinkedIn"]) expect(system).toContain(text);
    expect(system).not.toMatch(/Gulf|EMEA/);
    expect(system).toMatch(/every target/);
  });

  it("asks for time-zone overlap only when a target is remote", async () => {
    const query = fakeQuery([success({ leads: [] }), success({ leads: [] })]);
    const agent = createClaudeLeadsAgent({ ...claude, query, tokenStore: createMemoryTokenStore(TOKEN) });
    const inPerson = { ...input, preferences: { ...input.preferences, locationTargets: input.preferences.locationTargets.slice(1) } };

    await agent(input);
    await agent(inPerson);

    expect(query.calls[0].prompt).toContain("Europe/Berlin");
    expect(query.calls[1].prompt).not.toContain("Europe/Berlin");
    expect(String(query.calls[0].options?.systemPrompt)).toMatch(/time-zone overlap[^.]*only[^.]*remote target/i);
  });

  it("refuses to run without the token, pointing to setup", async () => {
    const query = fakeQuery([]);

    await expect(createClaudeLeadsAgent({ ...claude, query, tokenStore: createMemoryTokenStore() })(input)).rejects.toThrow(MissingTokenError);
    await expect(createClaudeLeadsAgent({ ...claude, query, tokenStore: createMemoryTokenStore() })(input)).rejects.toThrow(/setup, step 1/);
    expect(query.calls).toHaveLength(0);
  });

  it("fails with the agent's errors when it does not finish, never revealing the token", async () => {
    const query = fakeQuery([
      { type: "result", subtype: "error_during_execution", is_error: true, errors: [`401 for token ${TOKEN}`] },
    ]);

    const run = createClaudeLeadsAgent({ ...claude, query, tokenStore: createMemoryTokenStore(TOKEN) })(input);

    await expect(run).rejects.toThrow("The leads agent stopped (error_during_execution): 401 for token [token]");
  });

  it("fails with the reason when the result is an error, such as a rejected token", async () => {
    const query = fakeQuery([
      { type: "result", subtype: "success", is_error: true, result: "Failed to authenticate. API Error: 401 OAuth access token is invalid." },
    ]);

    await expect(createClaudeLeadsAgent({ ...claude, query, tokenStore: createMemoryTokenStore(TOKEN) })(input)).rejects.toThrow(
      "The leads agent failed: Failed to authenticate. API Error: 401 OAuth access token is invalid.",
    );
  });

  it("hides the token in errors the SDK throws", async () => {
    const query = (() => {
      throw new Error(`spawn failed with ${TOKEN}`);
    }) as unknown as QueryFn;

    await expect(createClaudeLeadsAgent({ ...claude, query, tokenStore: createMemoryTokenStore(TOKEN) })(input)).rejects.toThrow("spawn failed with [token]");
  });

  /** A query that ends only when the agent's abort controller fires (or already has). */
  const queryUntilAborted = ((params: Parameters<QueryFn>[0]) =>
    (async function* () {
      const signal = params.options!.abortController!.signal;
      await new Promise((_, reject) => (signal.aborted ? reject(new Error("aborted")) : signal.addEventListener("abort", () => reject(new Error("aborted")))));
    })()) as unknown as QueryFn;

  it("stops the agent when the run's signal aborts, saying so", async () => {
    const abort = new AbortController();

    const run = createClaudeLeadsAgent({ ...claude, query: queryUntilAborted, tokenStore: createMemoryTokenStore(TOKEN) })({ ...input, signal: abort.signal });
    const settled = expect(run).rejects.toThrow("The leads agent was stopped.");
    setTimeout(() => abort.abort(), 10);

    await settled;
  });

  it("stops at once when the run's signal is already aborted", async () => {
    const abort = new AbortController();
    abort.abort();

    const run = createClaudeLeadsAgent({ ...claude, query: queryUntilAborted, tokenStore: createMemoryTokenStore(TOKEN) })({ ...input, signal: abort.signal });

    await expect(run).rejects.toThrow("The leads agent was stopped.");
  });

  it("asks for each lead's fields without the rules, so an invalid lead is dropped on its own", async () => {
    const query = fakeQuery([success({ leads: [] })]);

    await createClaudeLeadsAgent({ ...claude, query, tokenStore: createMemoryTokenStore(TOKEN) })(input);

    const schema = JSON.stringify(query.calls[0].options?.outputFormat?.schema);
    expect(schema).toContain('"postingUrl"');
    for (const field of ["location", "workMode", "targetIndex"]) expect(schema).toContain(`"${field}"`);
    expect(schema).not.toContain("remoteScope");
    expect(schema).not.toMatch(/"format"|"minimum"|"maximum"|"minLength"/);
    // Claude Code rejects a draft 2020-12 schema ("no schema with key or ref").
    expect(query.calls[0].options?.outputFormat?.schema.$schema).toBe("http://json-schema.org/draft-07/schema#");
  });

  it("fails when the agent ends without a result", async () => {
    const query = fakeQuery([{ type: "assistant" }]);

    await expect(createClaudeLeadsAgent({ ...claude, query, tokenStore: createMemoryTokenStore(TOKEN) })(input)).rejects.toThrow(
      "The leads agent ended without a result.",
    );
  });
});

describe("the leads agent's run events", () => {
  it("records the agent's text, tool calls and their results as run events", async () => {
    const events: RunEventInput[] = [];
    const toolUse = (id: string, name: string, toolInput: unknown) => ({ type: "tool_use", id, name, input: toolInput });
    const query = fakeQuery([
      { type: "assistant", message: { content: [{ type: "text", text: "Searching." }, toolUse("1", "WebSearch", { query: "remote AI engineer" })] } },
      { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "1", content: "results" }] } },
      success({ leads: [] }),
    ]);

    await createClaudeLeadsAgent({ ...claude, query, tokenStore: createMemoryTokenStore(TOKEN) })({ ...input, onEvent: (event) => events.push(event) });

    expect(events).toEqual([
      { type: "text", text: "Searching." },
      { type: "tool-call", id: "1", name: "WebSearch", input: { query: "remote AI engineer" } },
      { type: "tool-result", id: "1", name: "WebSearch", output: "results" },
    ]);
  });

  it("leaves the progress tools' own calls out, since they are reported as plan and step events", async () => {
    const events: RunEventInput[] = [];
    const query = fakeQuery([
      { type: "assistant", message: { content: [{ type: "tool_use", id: "p", name: "mcp__progress__set_search_plan", input: { steps: ["a"] } }] } },
      { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "p", content: "Plan recorded" }] } },
      success({ leads: [] }),
    ]);

    await createClaudeLeadsAgent({ ...claude, query, tokenStore: createMemoryTokenStore(TOKEN) })({ ...input, onEvent: (event) => events.push(event) });

    expect(events).toEqual([]);
  });

  it("turns the plan and step tools into events, rejecting steps outside the plan", async () => {
    const events: RunEventInput[] = [];
    const tools = progressToolHandlers((event) => events.push(event));

    await tools.setSearchPlan({ steps: ["HN", "Wellfound"] });
    const done = await tools.completeStep({ step: 1 });
    const outside = await tools.completeStep({ step: 2 });

    expect(events).toEqual([{ type: "plan", steps: ["HN", "Wellfound"] }, { type: "step-done", step: 1 }]);
    expect(done.isError).toBeUndefined();
    expect(outside).toMatchObject({ isError: true, content: [{ text: expect.stringContaining("no step 2") }] });
  });

  it("gives the agent the ask_user tool", async () => {
    const query = fakeQuery([success({ leads: [] })]);

    await createClaudeLeadsAgent({ ...claude, query, tokenStore: createMemoryTokenStore(TOKEN) })(input);

    const { options } = query.calls[0];
    expect(options?.allowedTools).toContain("mcp__ask__ask_user");
    expect(Object.keys(options?.mcpServers ?? {})).toContain("ask");
  });

  it("puts every earlier answer in the prompt, naming skipped questions", async () => {
    const query = fakeQuery([success({ leads: [] })]);
    const priorAnswers = [
      { text: "What salary floor?", answer: "100k" },
      { text: "Need visa sponsorship?", answer: null },
    ];

    await createClaudeLeadsAgent({ ...claude, query, tokenStore: createMemoryTokenStore(TOKEN) })({ ...input, priorAnswers });

    expect(query.calls[0].prompt).toContain("Question: What salary floor?");
    expect(query.calls[0].prompt).toContain("Answer: 100k");
    expect(query.calls[0].prompt).toMatch(/Need visa sponsorship\?\n\s+The user skipped this question/);
  });

  it("leaves the prompt without an answers section on a fresh run", async () => {
    const query = fakeQuery([success({ leads: [] })]);

    await createClaudeLeadsAgent({ ...claude, query, tokenStore: createMemoryTokenStore(TOKEN) })(input);

    expect(query.calls[0].prompt).not.toContain("already asked");
  });
});

import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ASK_USER_INPUT, ASK_USER_TOOL, askUserHandler, askUserServer } from "./ask-user";

describe("the ask_user tool", () => {
  it("takes a batch of questions with an optional hint and suggestions", () => {
    const schema = z.object(ASK_USER_INPUT);

    expect(schema.safeParse({ questions: [{ id: "a", text: "Q?" }, { id: "b", text: "R?", hint: "h", suggestions: ["x"] }] }).success).toBe(true);
    expect(schema.safeParse({ questions: [] }).success).toBe(false);
    expect(schema.safeParse({ questions: [{ id: "a" }] }).success).toBe(false);
  });

  it("hands the questions to the run and returns the answers and skipped ids as JSON text", async () => {
    const asked: unknown[] = [];
    const handler = askUserHandler(async (questions) => {
      asked.push(questions);
      return { answers: [{ id: "a", text: "yes" }], skipped: ["b"] };
    });

    const result = await handler({ questions: [{ id: "a", text: "Q?" }, { id: "b", text: "R?" }] });

    expect(asked).toEqual([[{ id: "a", text: "Q?" }, { id: "b", text: "R?" }]]);
    expect(result.isError).toBeUndefined();
    expect(JSON.parse(result.content[0].text)).toEqual({ answers: [{ id: "a", text: "yes" }], skipped: ["b"] });
  });

  it("returns a tool error when the run stops while waiting", async () => {
    const handler = askUserHandler(async () => {
      throw new Error("The run was stopped while waiting for an answer.");
    });

    const result = await handler({ questions: [{ id: "a", text: "Q?" }] });

    expect(result).toMatchObject({ isError: true, content: [{ text: "The run was stopped while waiting for an answer." }] });
  });

  it("builds an in-process MCP server for the Agent SDK", async () => {
    const server = await askUserServer(async () => ({ answers: [], skipped: [] }));

    expect(server).toMatchObject({ type: "sdk", name: "ask" });
    expect(ASK_USER_TOOL).toBe("mcp__ask__ask_user");
  });
});

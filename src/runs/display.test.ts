import { describe, expect, it } from "vitest";
import { toDisplay } from "./display";
import type { RunEvent, RunEventPayload } from "./types";

function events(...payloads: RunEventPayload[]): RunEvent[] {
  return payloads.map((payload, index) => ({ ...payload, seq: index + 1, at: "2026-01-01T00:00:00.000Z" }));
}

describe("toDisplay", () => {
  it("shows nothing for no events", () => {
    expect(toDisplay([])).toEqual({ items: [], plan: null });
  });

  it("maps text and reasoning to messages in order", () => {
    const { items } = toDisplay(events({ type: "reasoning", text: "hmm" }, { type: "text", text: "hello" }));
    expect(items).toEqual([
      { kind: "reasoning", key: "1", text: "hmm" },
      { kind: "message", key: "2", text: "hello" },
    ]);
  });

  it("pairs a tool result with its call, at the call's place", () => {
    const { items } = toDisplay(
      events(
        { type: "tool-call", id: "a", name: "WebSearch", input: { query: "x" } },
        { type: "text", text: "between" },
        { type: "tool-result", id: "a", output: "found", truncated: true },
      ),
    );
    expect(items).toEqual([
      { kind: "tool", key: "1", id: "a", name: "WebSearch", input: { query: "x" }, state: "done", output: "found", truncated: true },
      { kind: "message", key: "2", text: "between" },
    ]);
  });

  it("keeps a call without a result pending, or stopped once the run is over", () => {
    const list = events({ type: "tool-call", id: "a", name: "Bash", input: {} });
    expect(toDisplay(list).items[0]).toMatchObject({ kind: "tool", state: "pending", output: null, truncated: false });
    expect(toDisplay(list, { finished: true }).items[0]).toMatchObject({ state: "stopped" });
  });

  it("marks an error result", () => {
    const { items } = toDisplay(
      events({ type: "tool-call", id: "a", name: "Bash", input: {} }, { type: "tool-result", id: "a", output: "boom", truncated: false, isError: true }),
    );
    expect(items[0]).toMatchObject({ state: "error", output: "boom" });
  });

  it("shows a result whose call is missing as its own tool", () => {
    const { items } = toDisplay(events({ type: "tool-result", id: "z", name: "Read", output: "o", truncated: false }));
    expect(items).toEqual([{ kind: "tool", key: "1", id: "z", name: "Read", input: null, state: "done", output: "o", truncated: false }]);
  });

  it("shows the plan as tasks with done state, replaced by a later plan", () => {
    const first = toDisplay(events({ type: "plan", steps: ["a", "b"] }, { type: "step-done", step: 1 }));
    expect(first.plan).toEqual({
      steps: [
        { text: "a", done: false },
        { text: "b", done: true },
      ],
    });
    expect(first.items).toEqual([{ kind: "plan", key: "1" }]);

    const second = toDisplay(events({ type: "plan", steps: ["a", "b"] }, { type: "step-done", step: 0 }, { type: "plan", steps: ["c"] }));
    expect(second.plan).toEqual({ steps: [{ text: "c", done: false }] });
    expect(second.items).toEqual([{ kind: "plan", key: "1" }]);
  });

  it("ignores a step done outside the plan", () => {
    expect(toDisplay(events({ type: "step-done", step: 3 })).plan).toBeNull();
    expect(toDisplay(events({ type: "plan", steps: ["a"] }, { type: "step-done", step: 3 })).plan).toEqual({ steps: [{ text: "a", done: false }] });
  });

  it("pairs an answer with its question", () => {
    const { items } = toDisplay(
      events({ type: "question", id: "q", text: "Which?", options: ["a", "b"] }, { type: "text", text: "waiting" }, { type: "answer", id: "q", text: "a" }),
    );
    expect(items).toEqual([
      { kind: "question", key: "1", id: "q", text: "Which?", options: ["a", "b"], answer: "a" },
      { kind: "message", key: "2", text: "waiting" },
    ]);
  });

  it("leaves an unanswered question open and shows a lone answer", () => {
    expect(toDisplay(events({ type: "question", id: "q", text: "Which?" })).items).toEqual([
      { kind: "question", key: "1", id: "q", text: "Which?", options: [], answer: null },
    ]);
    expect(toDisplay(events({ type: "answer", id: "q", text: "a" })).items).toEqual([{ kind: "answer", key: "1", id: "q", text: "a" }]);
  });

  it("maps status events", () => {
    const { items } = toDisplay(events({ type: "status", state: "failed", message: "no" }, { type: "status", state: "finishing" }));
    expect(items).toEqual([
      { kind: "status", key: "1", state: "failed", message: "no" },
      { kind: "status", key: "2", state: "finishing", message: null },
    ]);
  });
});

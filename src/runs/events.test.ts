import { beforeEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "@/db/client";
import { appendRunEvent, listRunEvents } from "./events";
import { createRun, deleteRun } from "./store";
import { MAX_TOOL_RESULT_LENGTH, type RunEventInput } from "./types";

let db: Db;
let runId: number;
beforeEach(() => {
  db = openDb(":memory:");
  runId = createRun(db, { kind: "lead-search", status: "running" }).id;
});

describe("the run event store", () => {
  it("numbers a run's events from 1 in the order they were appended", () => {
    const first = appendRunEvent(db, runId, { type: "text", text: "Hello" });
    const second = appendRunEvent(db, runId, { type: "plan", steps: ["HN", "Wellfound"] });

    expect([first.seq, second.seq]).toEqual([1, 2]);
    expect(listRunEvents(db, runId)).toEqual([
      { seq: 1, at: first.at, type: "text", text: "Hello" },
      { seq: 2, at: second.at, type: "plan", steps: ["HN", "Wellfound"] },
    ]);
  });

  it("numbers each run's events separately", () => {
    const other = createRun(db, { kind: "lead-search", status: "running" }).id;
    appendRunEvent(db, runId, { type: "text", text: "a" });
    appendRunEvent(db, runId, { type: "text", text: "b" });

    expect(appendRunEvent(db, other, { type: "text", text: "c" }).seq).toBe(1);
    expect(listRunEvents(db, other)).toHaveLength(1);
  });

  it("stamps events with the time they were recorded, as an ISO string", () => {
    const event = appendRunEvent(db, runId, { type: "text", text: "x" }, new Date("2026-12-01T10:00:00.250Z"));

    expect(event.at).toBe("2026-12-01T10:00:00.250Z");
    expect(listRunEvents(db, runId)[0].at).toBe("2026-12-01T10:00:00.250Z");
  });

  it("lists only the events after a sequence number", () => {
    for (const text of ["a", "b", "c", "d"]) appendRunEvent(db, runId, { type: "text", text });

    expect(listRunEvents(db, runId, { after: 2 }).map((event) => event.seq)).toEqual([3, 4]);
    expect(listRunEvents(db, runId, { after: 4 })).toEqual([]);
    expect(listRunEvents(db, runId, { after: 0 })).toHaveLength(4);
  });

  it("stores every event type whole and reads it back", () => {
    const long = "x".repeat(10_000);
    const events: RunEventInput[] = [
      { type: "text", text: long },
      { type: "reasoning", text: long },
      { type: "tool-call", id: "t1", name: "WebSearch", input: { query: "ai engineer", nested: { n: [1, 2] } } },
      { type: "plan", steps: ["a", "b"] },
      { type: "step-done", step: 1 },
      { type: "question", id: "q1", text: "Which country?", options: ["UK", "DE"] },
      { type: "answer", id: "q1", text: "UK" },
      { type: "status", state: "finishing", message: "Saving" },
    ];

    for (const event of events) appendRunEvent(db, runId, event);

    expect(listRunEvents(db, runId).map((event) => ({ ...event, seq: undefined, at: undefined }))).toEqual(events.map((event) => ({ ...event, seq: undefined, at: undefined })));
  });

  it("keeps a short tool result whole, with truncated false", () => {
    appendRunEvent(db, runId, { type: "tool-result", id: "t1", name: "WebFetch", output: "ok" });

    expect(listRunEvents(db, runId)[0]).toMatchObject({ type: "tool-result", output: "ok", truncated: false });
  });

  it("keeps a tool result of exactly the cap whole", () => {
    appendRunEvent(db, runId, { type: "tool-result", id: "t1", output: "y".repeat(MAX_TOOL_RESULT_LENGTH) });

    expect(listRunEvents(db, runId)[0]).toMatchObject({ output: "y".repeat(MAX_TOOL_RESULT_LENGTH), truncated: false });
  });

  it("cuts a longer tool result to 2,000 characters and flags it truncated", () => {
    const stored = appendRunEvent(db, runId, { type: "tool-result", id: "t1", output: "z".repeat(5000), isError: true });

    expect(stored).toMatchObject({ type: "tool-result", truncated: true, isError: true });
    expect((stored as { output: string }).output).toHaveLength(2000);
    expect(listRunEvents(db, runId)[0]).toMatchObject({ output: "z".repeat(2000), truncated: true });
  });

  it("is deleted with its run", () => {
    appendRunEvent(db, runId, { type: "text", text: "a" });

    deleteRun(db, runId);

    expect(listRunEvents(db, runId)).toEqual([]);
  });
});

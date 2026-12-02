import { describe, expect, it } from "vitest";
import type { RunEvent, RunEventInput } from "@/runs/types";
import { estimateProgress, foldProgress, INITIAL_PROGRESS, type LeadRunProgress } from "./progress";

const MIN = 60_000;
const started = new Date("2026-12-01T10:00:00Z");
const at = (minutes: number) => new Date(started.getTime() + minutes * MIN);

const search = (query: string): RunEventInput => ({ type: "tool-call", id: query, name: "WebSearch", input: { query } });
const fetchPage = (url: string): RunEventInput => ({ type: "tool-call", id: url, name: "WebFetch", input: { url, prompt: "x" } });
const finishing: RunEventInput = { type: "status", state: "finishing" };

function withEvents(...events: RunEventInput[]): LeadRunProgress {
  return foldProgress(events);
}

describe("leads run progress", () => {
  it("records the agent's plan and each step it completes, once", () => {
    const progress = withEvents(
      { type: "plan", steps: ["HN Who is hiring", "Wellfound", "Remotive"] },
      { type: "step-done", step: 1 },
      { type: "step-done", step: 1 },
      { type: "step-done", step: 7 },
    );

    expect(progress.steps).toEqual(["HN Who is hiring", "Wellfound", "Remotive"]);
    expect(progress.done).toEqual([1]);
  });

  it("counts searches and pages read, and shows the latest activity", () => {
    const progress = withEvents(
      search("remote  AI engineer\nEMEA"),
      fetchPage("https://www.wellfound.com/jobs/1"),
      fetchPage("https://remotive.com/x"),
    );

    expect(progress).toMatchObject({ searches: 1, pagesRead: 2, current: "Reading remotive.com" });
    expect(withEvents(search("remote  AI engineer\nEMEA")).current).toBe("Searching “remote AI engineer EMEA”");
  });

  it("keeps the steps already done when the agent revises its plan", () => {
    const progress = withEvents({ type: "plan", steps: ["a", "b"] }, { type: "step-done", step: 0 }, { type: "plan", steps: ["a", "b", "c", "d"] });

    expect(progress.done).toEqual([0]);
    expect(progress.steps).toHaveLength(4);
  });
});

describe("folding run events into progress", () => {
  it("shortens long search queries, and ignores page reads without a usable URL and tools it does not track", () => {
    const progress = withEvents(search("a".repeat(200)), fetchPage("not a url"), { type: "tool-call", id: "x", name: "Bash", input: { command: "ls" } });

    expect(progress).toMatchObject({ searches: 1, pagesRead: 0, current: `Searching “${"a".repeat(79)}…”` });
  });

  it("marks the run finishing on the finishing status, and ignores other statuses, text and results", () => {
    const events: RunEventInput[] = [
      { type: "status", state: "running" },
      { type: "text", text: "Searching." },
      { type: "tool-result", id: "a", output: "x" },
    ];

    expect(withEvents(...events).finishing).toBe(false);
    expect(withEvents(...events, finishing)).toMatchObject({ finishing: true, current: "Checking and saving the leads" });
  });

  it("folds stored events (with their sequence numbers) as it does new ones", () => {
    const stored: RunEvent[] = [
      { seq: 1, at: "2026-12-02T08:00:00.000Z", type: "plan", steps: ["HN"] },
      { seq: 2, at: "2026-12-02T08:00:01.000Z", type: "step-done", step: 0 },
    ];

    expect(foldProgress(stored)).toMatchObject({ steps: ["HN"], done: [0] });
  });

  it("is the initial progress for no events", () => {
    expect(foldProgress([])).toEqual(INITIAL_PROGRESS);
  });
});

describe("estimating how much of a run is left", () => {
  it("is indeterminate until the agent has a plan", () => {
    expect(estimateProgress(INITIAL_PROGRESS, started, at(1))).toEqual({ fraction: null, remainingMs: null, label: "Planning the search" });
  });

  it("leaves a share for checking and saving the leads, and has no time estimate before a step is done", () => {
    const progress = withEvents({ type: "plan", steps: ["a", "b", "c"] });

    expect(estimateProgress(progress, started, at(1))).toEqual({ fraction: 0, remainingMs: null, label: "0 of 3 steps done" });
  });

  it("estimates the time left from the pace of the steps done so far", () => {
    const progress = withEvents({ type: "plan", steps: ["a", "b", "c", "d"] }, { type: "step-done", step: 0 }, { type: "step-done", step: 1 });

    // Two steps in 6 minutes: 3 min a step, two left plus one share for the final answer.
    expect(estimateProgress(progress, started, at(6))).toEqual({ fraction: 2 / 5, remainingMs: 9 * MIN, label: "2 of 4 steps done" });
  });

  it("shows the final share once every step is done", () => {
    const progress = withEvents({ type: "plan", steps: ["a"] }, { type: "step-done", step: 0 }, finishing);

    expect(estimateProgress(progress, started, at(4))).toMatchObject({ fraction: 1 / 2, label: "Checking and saving the leads" });
  });
});

import { describe, expect, it } from "vitest";
import { applyLeadsEvent, estimateProgress, INITIAL_PROGRESS, type LeadRunProgress } from "./progress";

const MIN = 60_000;
const started = new Date("2026-12-01T10:00:00Z");
const at = (minutes: number) => new Date(started.getTime() + minutes * MIN);

function withEvents(...events: Parameters<typeof applyLeadsEvent>[1][]): LeadRunProgress {
  return events.reduce(applyLeadsEvent, INITIAL_PROGRESS);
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
      { type: "activity", kind: "search", detail: "remote AI engineer EMEA" },
      { type: "activity", kind: "fetch", detail: "wellfound.com" },
      { type: "activity", kind: "fetch", detail: "remotive.com" },
    );

    expect(progress).toMatchObject({ searches: 1, pagesRead: 2, current: "Reading remotive.com" });
  });

  it("keeps the steps already done when the agent revises its plan", () => {
    const progress = withEvents({ type: "plan", steps: ["a", "b"] }, { type: "step-done", step: 0 }, { type: "plan", steps: ["a", "b", "c", "d"] });

    expect(progress.done).toEqual([0]);
    expect(progress.steps).toHaveLength(4);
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
    const progress = withEvents({ type: "plan", steps: ["a"] }, { type: "step-done", step: 0 }, { type: "finishing" });

    expect(estimateProgress(progress, started, at(4))).toMatchObject({ fraction: 1 / 2, label: "Checking and saving the leads" });
  });
});

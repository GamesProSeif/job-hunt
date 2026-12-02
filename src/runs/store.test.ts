import { beforeEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "@/db/client";
import { listRunEvents } from "./events";
import { createRun, getLatestRun, getRun, listRuns, sweepInterruptedRuns, updateRun } from "./store";
import { RUN_STATUSES } from "./types";

let db: Db;
beforeEach(() => {
  db = openDb(":memory:");
});

describe("the run store", () => {
  it("lists runs newest first", () => {
    const first = createRun(db, { kind: "lead-search", status: "running" });
    const second = createRun(db, { kind: "lead-search", status: "queued" });

    expect(listRuns(db).map((run) => run.id)).toEqual([second.id, first.id]);
  });

  it("stores a running run with its start time, and a queued one without", () => {
    const now = new Date("2026-12-01T10:00:00Z");

    expect(createRun(db, { kind: "k", status: "running", now })).toMatchObject({ startedAt: now, createdAt: now, finishedAt: null, result: null });
    expect(createRun(db, { kind: "k", status: "queued", now })).toMatchObject({ startedAt: null, createdAt: now });
  });

  it("round-trips a run's input and result as JSON", () => {
    const run = createRun(db, { kind: "k", status: "running", input: { a: [1, 2] } });

    updateRun(db, run.id, { status: "succeeded", result: { found: 3 } });

    expect(getRun(db, run.id)).toMatchObject({ input: { a: [1, 2] }, result: { found: 3 }, status: "succeeded" });
  });

  it("finds the latest run of a kind", () => {
    createRun(db, { kind: "a", status: "running" });
    const b = createRun(db, { kind: "b", status: "running" });
    createRun(db, { kind: "a", status: "queued" });

    expect(getLatestRun(db, "b")?.id).toBe(b.id);
    expect(getLatestRun(db, "none")).toBeUndefined();
  });
});

describe("the startup sweep", () => {
  it("makes every queued, running and waiting run interrupted, and leaves finished runs alone", () => {
    const ids = Object.fromEntries(
      RUN_STATUSES.map((status) => {
        const run = createRun(db, { kind: "k", status: "running" });
        updateRun(db, run.id, { status });
        return [status, run.id];
      }),
    );
    const now = new Date("2026-12-02T08:00:00Z");

    const swept = sweepInterruptedRuns(db, now);

    expect(swept.map((run) => run.id).sort()).toEqual([ids.queued, ids.running, ids.waiting].sort());
    for (const status of ["queued", "running", "waiting"]) {
      expect(getRun(db, ids[status])).toMatchObject({ status: "interrupted", finishedAt: now, error: expect.stringContaining("closed") });
      expect(listRunEvents(db, ids[status]).at(-1)).toMatchObject({ type: "status", state: "interrupted" });
    }
    for (const status of ["succeeded", "failed", "cancelled", "interrupted"]) {
      expect(getRun(db, ids[status])).toMatchObject({ status, error: null });
      expect(listRunEvents(db, ids[status])).toEqual([]);
    }
  });

  it("does nothing when no run was active", () => {
    expect(sweepInterruptedRuns(db)).toEqual([]);
  });
});

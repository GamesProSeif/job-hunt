import { beforeEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "@/db/client";
import { manualClock } from "./clock";
import { listRunEvents } from "./events";
import { createRunKindRegistry, defineRunKind, RunFailure, type RunContext } from "./registry";
import { createScheduler, type Scheduler } from "./scheduler";
import { createRun, getRun, sweepInterruptedRuns } from "./store";

/** A kind whose runs wait to be finished by the test, and remember their context and input. */
function controllableKind(id: string, timeoutMs = 60_000) {
  const runs = new Map<number, { input: unknown; ctx: RunContext; resolve(value?: unknown): void; reject(error: Error): void }>();
  const kind = defineRunKind<unknown>({
    id,
    label: id,
    pluralLabel: `${id}s`,
    timeoutMs,
    execute: (ctx, input) =>
      new Promise((resolve, reject) => {
        runs.set(ctx.runId, { input, ctx, resolve, reject });
      }),
  });
  return { kind, runs, only: () => [...runs.values()].at(-1)! };
}

/** Let finished runs' promises settle, so the scheduler has recorded their outcome. */
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

let db: Db;
let clock: ReturnType<typeof manualClock>;
beforeEach(() => {
  db = openDb(":memory:");
  clock = manualClock(Date.parse("2026-12-02T08:00:00Z"));
});

function setup(...kinds: ReturnType<typeof controllableKind>[]): Scheduler {
  return createScheduler({ db, kinds: createRunKindRegistry(kinds.map((k) => k.kind)), clock });
}

const statusOf = (id: number) => getRun(db, id)!.status;

describe("starting runs", () => {
  it("starts a run at once when there is room, passing it its input", () => {
    const a = controllableKind("a");
    const scheduler = setup(a);

    const run = scheduler.start("a", { query: "x" });

    expect(run).toMatchObject({ kind: "a", status: "running", startedAt: new Date(clock.now()) });
    expect(a.runs.get(run.id)?.input).toEqual({ query: "x" });
  });

  it("stores a run it cannot start as queued, and does not run it", () => {
    const a = controllableKind("a");
    const scheduler = setup(a);
    scheduler.start("a", null);

    const queued = scheduler.start("a", null);

    expect(queued).toMatchObject({ status: "queued", startedAt: null });
    expect(a.runs.has(queued.id)).toBe(false);
  });

  it("rejects an unknown kind without storing a run", () => {
    const scheduler = setup(controllableKind("a"));

    expect(() => scheduler.start("nope", null)).toThrow(/no run kind "nope"/);
  });

  it("allows one active run per kind", () => {
    const a = controllableKind("a");
    const scheduler = setup(a);

    const first = scheduler.start("a", null);
    const second = scheduler.start("a", null);
    const third = scheduler.start("a", null);

    expect([statusOf(first.id), statusOf(second.id), statusOf(third.id)]).toEqual(["running", "queued", "queued"]);
  });

  it("allows two active runs overall, across kinds", () => {
    const [a, b, c] = [controllableKind("a"), controllableKind("b"), controllableKind("c")];
    const scheduler = setup(a, b, c);

    const ids = [scheduler.start("a", null), scheduler.start("b", null), scheduler.start("c", null)].map((run) => run.id);

    expect(ids.map(statusOf)).toEqual(["running", "running", "queued"]);
  });

  it("counts a waiting run as active", () => {
    const a = controllableKind("a");
    const scheduler = setup(a);
    const first = scheduler.start("a", null);
    a.only().ctx.setWaiting(true);

    const second = scheduler.start("a", null);

    expect([statusOf(first.id), statusOf(second.id)]).toEqual(["waiting", "queued"]);
  });
});

describe("the queue", () => {
  it("starts the oldest queued run when a slot frees, and runs it with its stored input", async () => {
    const a = controllableKind("a");
    const scheduler = setup(a);
    const first = scheduler.start("a", { n: 1 });
    const second = scheduler.start("a", { n: 2 });
    const third = scheduler.start("a", { n: 3 });

    a.runs.get(first.id)!.resolve("done");
    await flush();

    expect([statusOf(first.id), statusOf(second.id), statusOf(third.id)]).toEqual(["succeeded", "running", "queued"]);
    expect(a.runs.get(second.id)?.input).toEqual({ n: 2 });
    expect(getRun(db, second.id)?.startedAt).toEqual(new Date(clock.now()));
  });

  it("starts queued runs oldest first across kinds, skipping one that is blocked by its own kind", async () => {
    const [a, b, c] = [controllableKind("a"), controllableKind("b"), controllableKind("c")];
    const scheduler = setup(a, b, c);
    const a1 = scheduler.start("a", null);
    scheduler.start("b", null);
    const a2 = scheduler.start("a", null); // queued: a is busy, and so is overall
    const c1 = scheduler.start("c", null); // queued: overall is full

    // b finishes: a2 is older but blocked by a1, so c1 takes the slot.
    b.only().resolve();
    await flush();

    expect([statusOf(a1.id), statusOf(a2.id), statusOf(c1.id)]).toEqual(["running", "queued", "running"]);
  });

  it("never has more than two active runs, or more than one per kind, however runs finish", async () => {
    const [a, b] = [controllableKind("a"), controllableKind("b")];
    const scheduler = setup(a, b);
    const started = [...Array(3)].flatMap(() => [scheduler.start("a", null), scheduler.start("b", null)]);
    const check = () => {
      const rows = started.map((run) => getRun(db, run.id)!);
      const active = rows.filter((run) => run.status === "running" || run.status === "waiting");
      expect(active.length).toBeLessThanOrEqual(2);
      expect(active.filter((run) => run.kind === "a").length).toBeLessThanOrEqual(1);
      expect(active.filter((run) => run.kind === "b").length).toBeLessThanOrEqual(1);
    };

    check();
    for (let i = 0; i < 6; i++) {
      for (const run of [...a.runs.values(), ...b.runs.values()]) run.resolve();
      await flush();
      check();
    }

    expect(started.map((run) => statusOf(run.id))).toEqual(Array(6).fill("succeeded"));
  });

  it("starts a run that finished failing or throwing the same way: the slot frees", async () => {
    const a = controllableKind("a");
    const scheduler = setup(a);
    const first = scheduler.start("a", null);
    const second = scheduler.start("a", null);

    a.runs.get(first.id)!.reject(new Error("Boom"));
    await flush();

    expect(getRun(db, first.id)).toMatchObject({ status: "failed", error: "Boom" });
    expect(statusOf(second.id)).toBe("running");
  });
});

describe("cancelling", () => {
  it("cancels a queued run without starting it", () => {
    const a = controllableKind("a");
    const scheduler = setup(a);
    scheduler.start("a", null);
    const queued = scheduler.start("a", null);

    const cancelled = scheduler.cancel(queued.id);

    expect(cancelled).toMatchObject({ status: "cancelled", finishedAt: new Date(clock.now()) });
    expect(listRunEvents(db, queued.id).at(-1)).toMatchObject({ type: "status", state: "cancelled" });
  });

  it("aborts a running run, marks it cancelled, and frees its slot for the next queued run", () => {
    const a = controllableKind("a");
    const scheduler = setup(a);
    const first = scheduler.start("a", null);
    const second = scheduler.start("a", null);

    scheduler.cancel(first.id);

    expect(a.runs.get(first.id)!.ctx.signal.aborted).toBe(true);
    expect([statusOf(first.id), statusOf(second.id)]).toEqual(["cancelled", "running"]);
  });

  it("keeps a cancelled run cancelled when its code later fails or finishes, and records no more events from it", async () => {
    const a = controllableKind("a");
    const scheduler = setup(a);
    const run = scheduler.start("a", null);
    const live = a.runs.get(run.id)!;

    scheduler.cancel(run.id);
    live.ctx.emit({ type: "text", text: "late" });
    live.reject(new Error("aborted"));
    await flush();

    expect(getRun(db, run.id)).toMatchObject({ status: "cancelled", error: null });
    expect(listRunEvents(db, run.id).map((event) => event.type)).toEqual(["status", "status"]);
  });

  it("cancels a waiting run", () => {
    const a = controllableKind("a");
    const scheduler = setup(a);
    const run = scheduler.start("a", null);
    a.only().ctx.setWaiting(true);

    expect(scheduler.cancel(run.id).status).toBe("cancelled");
  });

  it("leaves a finished run as it is", async () => {
    const a = controllableKind("a");
    const scheduler = setup(a);
    const run = scheduler.start("a", null);
    a.only().resolve();
    await flush();

    expect(scheduler.cancel(run.id).status).toBe("succeeded");
  });

  it("throws for a run that does not exist", () => {
    expect(() => setup(controllableKind("a")).cancel(99)).toThrow(/Run 99 not found/);
  });
});

describe("finishing", () => {
  it("records the result of a run that succeeds", async () => {
    const a = controllableKind("a");
    const scheduler = setup(a);
    const run = scheduler.start("a", null);

    a.only().resolve({ found: 3 });
    await flush();

    expect(getRun(db, run.id)).toMatchObject({ status: "succeeded", result: { found: 3 }, error: null, finishedAt: new Date(clock.now()) });
  });

  it("fails a run whose code throws, keeping the partial result of a RunFailure", async () => {
    const a = controllableKind("a");
    const scheduler = setup(a);
    const run = scheduler.start("a", null);

    a.only().reject(new RunFailure("Could not store", { dropped: 2 }));
    await flush();

    expect(getRun(db, run.id)).toMatchObject({ status: "failed", error: "Could not store", result: { dropped: 2 } });
  });

  it("logs each state change as a status event, ending with the final one", async () => {
    const a = controllableKind("a");
    const scheduler = setup(a);
    scheduler.start("a", null);
    const queued = scheduler.start("a", null);
    a.runs.get(1)!.resolve();
    await flush();
    a.runs.get(queued.id)!.ctx.emit({ type: "text", text: "hi" });
    a.runs.get(queued.id)!.ctx.setWaiting(true);
    a.runs.get(queued.id)!.ctx.setWaiting(false);
    a.runs.get(queued.id)!.reject(new Error("Nope"));
    await flush();

    expect(listRunEvents(db, 1).map((event) => (event.type === "status" ? event.state : event.type))).toEqual(["running", "succeeded"]);
    expect(listRunEvents(db, queued.id).map((event) => (event.type === "status" ? event.state : event.type))).toEqual([
      "queued",
      "running",
      "text",
      "waiting",
      "running",
      "failed",
    ]);
  });
});

describe("the timeout", () => {
  it("fails a run that has run for its whole time, aborts it and frees its slot", () => {
    const a = controllableKind("a", 10 * 60_000);
    const scheduler = setup(a);
    const first = scheduler.start("a", null);
    const second = scheduler.start("a", null);

    clock.advance(10 * 60_000 - 1);
    expect(statusOf(first.id)).toBe("running");
    clock.advance(1);

    expect(getRun(db, first.id)).toMatchObject({ status: "failed", error: "The a did not finish within 10 minutes of running." });
    expect(a.runs.get(first.id)!.ctx.signal.aborted).toBe(true);
    expect(statusOf(second.id)).toBe("running");
  });

  it("does not count the time a run spends queued", () => {
    const a = controllableKind("a", 10 * 60_000);
    const scheduler = setup(a);
    const first = scheduler.start("a", null);
    const second = scheduler.start("a", null);
    clock.advance(9 * 60_000);
    a.runs.get(first.id)!.resolve();

    return flush().then(() => {
      clock.advance(9 * 60_000);
      expect(statusOf(second.id)).toBe("running");
      clock.advance(60_000);
      expect(statusOf(second.id)).toBe("failed");
    });
  });

  it("does not count the time a run spends waiting for the user", () => {
    const a = controllableKind("a", 10 * 60_000);
    const scheduler = setup(a);
    const run = scheduler.start("a", null);
    const { ctx } = a.only();

    clock.advance(6 * 60_000);
    ctx.setWaiting(true);
    clock.advance(3 * 60 * 60_000);
    expect(statusOf(run.id)).toBe("waiting");
    ctx.setWaiting(false);
    clock.advance(3 * 60_000);
    expect(statusOf(run.id)).toBe("running");
    clock.advance(60_000);

    expect(statusOf(run.id)).toBe("failed");
  });

  it("keeps the result of a run that finishes in time", async () => {
    const a = controllableKind("a", 1000);
    const scheduler = setup(a);
    const run = scheduler.start("a", null);

    clock.advance(900);
    a.only().resolve("ok");
    await flush();
    clock.advance(10_000);

    expect(statusOf(run.id)).toBe("succeeded");
  });
});

describe("after a restart", () => {
  it("starts runs again from the queue only after the sweep has interrupted the old ones", () => {
    const a = controllableKind("a");
    const left = createRun(db, { kind: "a", status: "running" });
    const queued = createRun(db, { kind: "a", status: "queued" });

    sweepInterruptedRuns(db);
    const scheduler = setup(a);
    const fresh = scheduler.start("a", null);

    expect([statusOf(left.id), statusOf(queued.id), statusOf(fresh.id)]).toEqual(["interrupted", "interrupted", "running"]);
  });
});

describe("the Claude Code check when a run leaves the queue", () => {
  const missing = { kind: "missing" as const, message: "Claude Code is not installed.", installCommand: "curl x | bash" };
  const found = async () => ({ ok: true as const, path: "/opt/claude", version: "2.1.332" });

  function claudeKind(id: string) {
    const kind = controllableKind(id);
    return { ...kind, kind: { ...kind.kind, usesClaudeCode: true } };
  }

  it("fails a queued run with the typed error when Claude Code went missing while it waited, and starts the next", async () => {
    const a = claudeKind("a");
    const b = controllableKind("b");
    let check: () => Promise<Awaited<ReturnType<typeof found>> | { ok: false; error: typeof missing }> = found;
    const scheduler = createScheduler({ db, kinds: createRunKindRegistry([a.kind, b.kind]), clock, checkClaude: () => check() });
    const first = scheduler.start("a");
    const queued = scheduler.start("a");
    await flush();
    expect(a.runs.get(first.id)!.ctx.claudeCode).toEqual({ path: "/opt/claude", version: "2.1.332" });
    check = async () => ({ ok: false, error: missing });

    a.runs.get(first.id)!.resolve();
    await flush();

    expect(getRun(db, queued.id)).toMatchObject({ status: "failed", error: missing.message, result: { claudeCodeError: missing } });
    expect(a.runs.has(queued.id)).toBe(false);
    expect(listRunEvents(db, queued.id).at(-1)).toMatchObject({ type: "status", state: "failed", message: missing.message });
  });

  it("frees the slot of a run that failed the check, so the next queued run starts", async () => {
    const a = claudeKind("a");
    const b = controllableKind("b");
    const checks = [{ ok: false as const, error: missing }, { ok: true as const, path: "/p", version: "2.1.332" }];
    const scheduler = createScheduler({ db, kinds: createRunKindRegistry([a.kind, b.kind]), clock, checkClaude: async () => checks.shift()! });

    const failing = scheduler.start("a");
    const queued = scheduler.start("a");
    await flush();

    expect(statusOf(failing.id)).toBe("failed");
    expect(statusOf(queued.id)).toBe("running");
    expect(a.runs.has(queued.id)).toBe(true);
  });

  it("does not check a kind that does not use Claude Code", () => {
    const b = controllableKind("b");
    const scheduler = createScheduler({ db, kinds: createRunKindRegistry([b.kind]), clock, checkClaude: async () => { throw new Error("checked"); } });

    const run = scheduler.start("b");

    expect(b.runs.has(run.id)).toBe(true);
  });

  it("does not start a run cancelled while it was being checked", async () => {
    const a = claudeKind("a");
    const scheduler = createScheduler({ db, kinds: createRunKindRegistry([a.kind]), clock, checkClaude: found });

    const run = scheduler.start("a");
    scheduler.cancel(run.id);
    await flush();

    expect(statusOf(run.id)).toBe("cancelled");
    expect(a.runs.has(run.id)).toBe(false);
  });
});

describe("the log", () => {
  it("records each run starting and ending, failures as errors", async () => {
    const a = controllableKind("a");
    const lines: string[] = [];
    const log = { info: (...args: unknown[]) => void lines.push(`INFO ${args.join(" ")}`), error: (...args: unknown[]) => void lines.push(`ERROR ${args.join(" ")}`) };
    const scheduler = createScheduler({ db, kinds: createRunKindRegistry([a.kind]), clock, log });

    const first = scheduler.start("a", null);
    a.only().resolve();
    await flush();
    const second = scheduler.start("a", null);
    a.only().reject(new Error("The model refused"));
    await flush();

    expect(lines).toEqual([
      `INFO Run ${first.id} (a) started`,
      `INFO Run ${first.id} (a) succeeded`,
      `INFO Run ${second.id} (a) started`,
      `ERROR Run ${second.id} (a) failed: The model refused`,
    ]);
  });
});

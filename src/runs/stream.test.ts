import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { streamRunEvents } from "./stream";
import type { RunEvent, RunStatus } from "./types";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const event = (seq: number, extra: object = { type: "text", text: `t${seq}` }): RunEvent => ({ seq, at: "2026-12-02T08:00:00.000Z", ...extra }) as RunEvent;

/** A run whose events and status the test controls. */
function fakeRun(status: RunStatus = "running") {
  const state = { status: status as RunStatus | undefined, events: [] as RunEvent[] };
  return {
    state,
    source: {
      getStatus: () => state.status,
      getEvents: (after: number) => state.events.filter((e) => e.seq > after),
    },
  };
}

async function readAll(stream: ReadableStream<Uint8Array>): Promise<string> {
  const decoder = new TextDecoder();
  let text = "";
  const reader = stream.getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return text;
    text += decoder.decode(value);
  }
}

describe("a run's event stream", () => {
  it("sends the events so far at once, then each new event once, and closes when the run reaches a final status", async () => {
    const run = fakeRun();
    run.state.events = [event(1), event(2)];
    const text = readAll(streamRunEvents(run.source, { intervalMs: 1000 }));

    await vi.advanceTimersByTimeAsync(1000); // nothing new
    run.state.events.push(event(3));
    await vi.advanceTimersByTimeAsync(1000);
    run.state.events.push(event(4, { type: "status", state: "succeeded" }));
    run.state.status = "succeeded";
    await vi.advanceTimersByTimeAsync(1000);

    const sent = await text;
    expect([...sent.matchAll(/^id: (\d+)$/gm)].map((m) => Number(m[1]))).toEqual([1, 2, 3, 4]);
    expect(sent).toContain(`data: ${JSON.stringify(event(3))}\n\n`);
  });

  it("resumes after a sequence number", async () => {
    const run = fakeRun("succeeded");
    run.state.events = [event(1), event(2), event(3)];

    const sent = await readAll(streamRunEvents(run.source, { after: 2 }));

    expect([...sent.matchAll(/^id: (\d+)$/gm)].map((m) => Number(m[1]))).toEqual([3]);
  });

  it("closes at once for a run that already finished, after sending what it has", async () => {
    const run = fakeRun("failed");
    run.state.events = [event(1), event(2, { type: "status", state: "failed" })];

    const sent = await readAll(streamRunEvents(run.source));

    expect(sent.match(/^id: /gm)).toHaveLength(2);
  });

  it("closes a stream for a run that is not found", async () => {
    const run = fakeRun();
    run.state.status = undefined;

    expect(await readAll(streamRunEvents(run.source))).toBe("event: missing\ndata: null\n\n");
  });

  it("keeps a queued run's stream open", async () => {
    const run = fakeRun("queued");
    const stream = streamRunEvents(run.source, { intervalMs: 1000 });
    const reader = stream.getReader();
    let closed = false;
    void reader.closed.then(() => (closed = true));

    await vi.advanceTimersByTimeAsync(60_000);

    expect(closed).toBe(false);
    await reader.cancel();
  });

  it("sends a keep-alive comment on an idle stream", async () => {
    const run = fakeRun();
    const text = readAll(streamRunEvents(run.source, { intervalMs: 1000, keepAliveMs: 5000 }));

    await vi.advanceTimersByTimeAsync(5000);
    run.state.status = "cancelled";
    await vi.advanceTimersByTimeAsync(1000);

    expect(await text).toContain(": keep-alive\n\n");
  });

  it("closes when the client goes away", async () => {
    const run = fakeRun();
    const abort = new AbortController();
    const text = readAll(streamRunEvents(run.source, { signal: abort.signal }));

    abort.abort();

    expect(await text).toBe("");
  });

  it("tries again on the next tick when the database is busy", async () => {
    const run = fakeRun();
    let failures = 1;
    const source = {
      getStatus: () => {
        if (failures-- > 0) throw new Error("SQLITE_BUSY");
        return run.state.status;
      },
      getEvents: run.source.getEvents,
    };
    run.state.events = [event(1)];
    run.state.status = "succeeded";
    const text = readAll(streamRunEvents(source, { intervalMs: 1000 }));

    await vi.advanceTimersByTimeAsync(1000);

    expect(await text).toContain("id: 1");
  });
});

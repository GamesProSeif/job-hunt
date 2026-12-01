import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { INITIAL_PROGRESS } from "./progress";
import type { LeadsRun } from "./runs";
import { streamRunEvents } from "./run-events";

const baseRun: LeadsRun = {
  id: 3,
  status: "running",
  startedAt: new Date("2026-12-01T10:00:00Z"),
  finishedAt: null,
  error: null,
  leadsFound: 0,
  leadsAdded: 0,
  droppedLeads: [],
  progress: INITIAL_PROGRESS,
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** Everything the stream sends until it closes, as text. */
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

describe("a leads run's event stream", () => {
  it("sends the run at once, then only its changes, and closes when it finishes", async () => {
    let run = baseRun;
    const stream = streamRunEvents(() => run, { intervalMs: 1000 });
    const text = readAll(stream);

    await vi.advanceTimersByTimeAsync(1000); // unchanged: nothing sent
    run = { ...run, progress: { ...INITIAL_PROGRESS, steps: ["HN"] } };
    await vi.advanceTimersByTimeAsync(1000);
    run = { ...run, status: "succeeded" };
    await vi.advanceTimersByTimeAsync(1000);

    const events = (await text).split("\n\n").filter(Boolean);
    expect(events.map((event) => JSON.parse(event.replace(/^data: /, "")))).toEqual([
      { id: 3, status: "running", startedAt: "2026-12-01T10:00:00.000Z", progress: INITIAL_PROGRESS },
      expect.objectContaining({ status: "running", progress: expect.objectContaining({ steps: ["HN"] }) }),
      expect.objectContaining({ status: "succeeded" }),
    ]);
  });

  it("reports a missing run and closes", async () => {
    expect(await readAll(streamRunEvents(() => undefined))).toBe("event: missing\ndata: null\n\n");
  });

  it("stops when the client goes away", async () => {
    const controller = new AbortController();
    const getRun = vi.fn(() => baseRun);
    const text = readAll(streamRunEvents(getRun, { signal: controller.signal, intervalMs: 1000 }));

    controller.abort();
    await vi.advanceTimersByTimeAsync(5000);

    expect(await text).toContain('"status":"running"');
    expect(getRun).toHaveBeenCalledTimes(1);
  });

  it("keeps an idle connection alive", async () => {
    let run = baseRun;
    const text = readAll(streamRunEvents(() => run, { intervalMs: 1000, keepAliveMs: 2500 }));

    await vi.advanceTimersByTimeAsync(3000);
    run = { ...run, status: "failed" };
    await vi.advanceTimersByTimeAsync(1000);

    expect(await text).toContain(": keep-alive\n\n");
  });
});

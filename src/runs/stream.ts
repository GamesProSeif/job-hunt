import { isFinalStatus, type RunEvent, type RunStatus } from "./types";

/** Where the stream reads a run from. */
export type RunEventSource = {
  /** The run's status now; undefined when there is no such run. */
  getStatus(): RunStatus | undefined;
  /** The run's events after a sequence number, in order. */
  getEvents(after: number): RunEvent[];
};

const encoder = new TextEncoder();

/**
 * A server-sent event stream of a run's events. It sends the events after `after` at once, then each new event as it
 * is recorded (checking every `intervalMs`), each with its sequence number as the SSE `id` so a client can resume with
 * `?after=` or `Last-Event-ID`. It closes once the run has a final status and its events are sent, or at once with an
 * `event: missing` for a run that does not exist. A comment line every `keepAliveMs` keeps idle connections open.
 */
export function streamRunEvents(
  source: RunEventSource,
  { after = 0, signal, intervalMs = 1000, keepAliveMs = 15_000 }: { after?: number; signal?: AbortSignal; intervalMs?: number; keepAliveMs?: number } = {},
): ReadableStream<Uint8Array> {
  let timer: ReturnType<typeof setInterval> | undefined;
  let keepAlive: ReturnType<typeof setInterval> | undefined;
  const stop = () => {
    clearInterval(timer);
    clearInterval(keepAlive);
  };

  return new ReadableStream({
    start(controller) {
      let last = after;
      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        stop();
        controller.close();
      };
      const send = (text: string) => {
        if (!closed) controller.enqueue(encoder.encode(text));
      };
      const check = () => {
        let status: RunStatus | undefined;
        let events: RunEvent[];
        try {
          // Status first: a run that is final here has recorded all its events by the time they are read.
          status = source.getStatus();
          events = status === undefined ? [] : source.getEvents(last);
        } catch {
          return; // A busy database: try again on the next tick.
        }
        if (status === undefined) {
          send("event: missing\ndata: null\n\n");
          return close();
        }
        for (const event of events) {
          send(`id: ${event.seq}\ndata: ${JSON.stringify(event)}\n\n`);
          last = event.seq;
        }
        if (isFinalStatus(status)) close();
      };

      signal?.addEventListener("abort", close);
      if (signal?.aborted) return close();
      check();
      if (closed) return;
      timer = setInterval(check, intervalMs);
      keepAlive = setInterval(() => send(": keep-alive\n\n"), keepAliveMs);
    },
    cancel: stop,
  });
}

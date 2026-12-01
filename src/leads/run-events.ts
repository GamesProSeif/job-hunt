import type { LeadRunStatus } from "./schema";
import type { LeadRunProgress } from "./progress";
import type { LeadsRun } from "./runs";

/** What the leads page needs to show a run's progress, as sent over the event stream (dates as ISO strings). */
export type LeadsRunSnapshot = {
  id: number;
  status: LeadRunStatus;
  startedAt: string;
  progress: LeadRunProgress | null;
};

export function runSnapshot(run: LeadsRun): LeadsRunSnapshot {
  return { id: run.id, status: run.status, startedAt: run.startedAt.toISOString(), progress: run.progress };
}

const encoder = new TextEncoder();

/**
 * A server-sent event stream of a run's snapshots. It sends the current snapshot at once, then each change, checking
 * every `intervalMs`, and closes after the run finishes (or is not found). A comment line every `keepAliveMs` keeps
 * idle connections open.
 */
export function streamRunEvents(
  getRun: () => LeadsRun | undefined,
  { signal, intervalMs = 1000, keepAliveMs = 15_000 }: { signal?: AbortSignal; intervalMs?: number; keepAliveMs?: number } = {},
): ReadableStream<Uint8Array> {
  let timer: ReturnType<typeof setInterval> | undefined;
  let keepAlive: ReturnType<typeof setInterval> | undefined;
  const stop = () => {
    clearInterval(timer);
    clearInterval(keepAlive);
  };

  return new ReadableStream({
    start(controller) {
      let last = "";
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
        let run: LeadsRun | undefined;
        try {
          run = getRun();
        } catch {
          return; // A busy database: try again on the next tick.
        }
        if (!run) {
          send("event: missing\ndata: null\n\n");
          return close();
        }
        const data = JSON.stringify(runSnapshot(run));
        if (data !== last) {
          last = data;
          send(`data: ${data}\n\n`);
        }
        if (run.status !== "running") close();
      };

      signal?.addEventListener("abort", close);
      check();
      if (closed) return;
      timer = setInterval(check, intervalMs);
      keepAlive = setInterval(() => send(": keep-alive\n\n"), keepAliveMs);
    },
    cancel: stop,
  });
}

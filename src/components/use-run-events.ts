"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { isFinalStatus, RUN_STATUSES, type RunEvent, type RunStatus } from "@/runs/types";

/** The status a run's latest status event reports, when it is one of the run statuses (kind phases are not). */
export function statusFromEvents(events: readonly RunEvent[], fallback: RunStatus): RunStatus {
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i];
    if (event.type === "status" && (RUN_STATUSES as readonly string[]).includes(event.state)) return event.state as RunStatus;
  }
  return fallback;
}

/**
 * A run's events: those the page already has, then each new one as it is recorded (the event stream resumes after the
 * last sequence number). While the run is not over, the stream stays open; when it reaches a final status, the page
 * is refreshed so its stored summary catches up. Fold the events with the kind's fold.
 */
export function useRunEvents(runId: number, initial: readonly RunEvent[], status: RunStatus): RunEvent[] {
  const router = useRouter();
  const [events, setEvents] = useState<RunEvent[]>([...initial]);

  useEffect(() => {
    if (isFinalStatus(status)) return;
    const last = initial.at(-1)?.seq ?? 0;
    const stream = new EventSource(`/runs/${runId}/events?after=${last}`);
    stream.onmessage = (message) => {
      const event = JSON.parse(message.data) as RunEvent;
      setEvents((current) => (current.some((known) => known.seq === event.seq) ? current : [...current, event]));
      if (event.type === "status" && (RUN_STATUSES as readonly string[]).includes(event.state)) {
        // The server closes the stream after the final status; close here too, or the browser reconnects.
        if (isFinalStatus(event.state as RunStatus)) stream.close();
        router.refresh();
      }
    };
    stream.addEventListener("missing", () => {
      stream.close();
      router.refresh();
    });
    return () => stream.close();
    // The stream is opened once per run; later events arrive through it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId]);

  return events;
}

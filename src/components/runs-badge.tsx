"use client";

import { useEffect, useState } from "react";
import { RUNS_CHANGED_EVENT } from "@/components/runs-changed";

const POLL_MS = 4000;

/** How many runs are waiting for the user's answers, or 0 until the first answer from the server. */
function useWaitingRuns(): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    let cancelled = false;
    async function load() {
      try {
        const response = await fetch("/runs/waiting", { cache: "no-store" });
        if (!response.ok) return;
        const body = (await response.json()) as { count?: number };
        if (!cancelled && typeof body.count === "number") setCount(body.count);
      } catch {
        // The server may be restarting; the next poll tries again.
      }
    }
    const start = () => {
      void load();
      timer ??= setInterval(() => void load(), POLL_MS);
    };
    const stop = () => {
      clearInterval(timer);
      timer = undefined;
    };
    const onVisibility = () => (document.visibilityState === "visible" ? start() : stop());
    const onChanged = () => void load();
    if (document.visibilityState === "visible") start();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener(RUNS_CHANGED_EVENT, onChanged);
    return () => {
      cancelled = true;
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener(RUNS_CHANGED_EVENT, onChanged);
    };
  }, []);
  return count;
}

/** The nav's count of runs waiting for an answer, polled every few seconds while the tab is visible. Renders nothing at zero. */
export function RunsBadge() {
  const count = useWaitingRuns();
  if (count === 0) return null;
  return (
    <span
      className="ml-auto inline-flex min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-medium text-primary-foreground tabular-nums group-data-[collapsible=icon]:hidden"
      aria-label={`${count} ${count === 1 ? "run" : "runs"} waiting for your answer`}
    >
      {count}
    </span>
  );
}

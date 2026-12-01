/**
 * How far a leads run has got. The agent declares a search plan up front and ticks steps off as it goes, so the
 * page can show "N of M steps" and an estimate of the time left; its web searches and page reads show as activity.
 */
export type LeadRunProgress = {
  /** The agent's search plan, in order; empty until it has one. */
  steps: string[];
  /** Indices of the plan steps it has finished. */
  done: number[];
  searches: number;
  pagesRead: number;
  /** What it is doing right now, for display; null before it starts. */
  current: string | null;
  /** The agent has answered and the run is checking and storing its leads. */
  finishing: boolean;
};

export const INITIAL_PROGRESS: LeadRunProgress = { steps: [], done: [], searches: 0, pagesRead: 0, current: null, finishing: false };

/** What the leads agent reports while it runs. */
export type LeadsAgentEvent =
  | { type: "plan"; steps: string[] }
  | { type: "step-done"; step: number }
  | { type: "activity"; kind: "search" | "fetch"; detail: string }
  | { type: "finishing" };

const FINISHING_LABEL = "Checking and saving the leads";

/** `progress` after `event`. Steps outside the plan, and steps already done, are ignored. */
export function applyLeadsEvent(progress: LeadRunProgress, event: LeadsAgentEvent): LeadRunProgress {
  switch (event.type) {
    case "plan":
      return { ...progress, steps: event.steps, done: progress.done.filter((step) => step < event.steps.length) };
    case "step-done": {
      const known = Number.isInteger(event.step) && event.step >= 0 && event.step < progress.steps.length;
      if (!known || progress.done.includes(event.step)) return progress;
      return { ...progress, done: [...progress.done, event.step], current: `Finished: ${progress.steps[event.step]}` };
    }
    case "activity":
      return event.kind === "search"
        ? { ...progress, searches: progress.searches + 1, current: `Searching “${event.detail}”` }
        : { ...progress, pagesRead: progress.pagesRead + 1, current: `Reading ${event.detail}` };
    case "finishing":
      return { ...progress, finishing: true, current: FINISHING_LABEL };
  }
}

/** The progress bar's state: `fraction` and `remainingMs` are null while they cannot be known yet. */
export type ProgressEstimate = { fraction: number | null; remainingMs: number | null; label: string };

/**
 * How much of the run is done and roughly how long is left. Each plan step is one share and the agent's final
 * answer one more, so the bar never reads full before the leads are saved. The time left assumes the remaining
 * shares take as long as the finished steps did on average.
 */
export function estimateProgress(progress: LeadRunProgress, startedAt: Date, now: Date): ProgressEstimate {
  const total = progress.steps.length;
  if (total === 0 && !progress.finishing) return { fraction: null, remainingMs: null, label: "Planning the search" };

  const shares = total + 1;
  const done = progress.finishing ? total : progress.done.length;
  const fraction = done / shares;
  if (progress.finishing) return { fraction, remainingMs: null, label: FINISHING_LABEL };

  const elapsed = Math.max(0, now.getTime() - startedAt.getTime());
  const remainingMs = done > 0 ? Math.round((elapsed / done) * (shares - done)) : null;
  return { fraction, remainingMs, label: `${done} of ${total} steps done` };
}

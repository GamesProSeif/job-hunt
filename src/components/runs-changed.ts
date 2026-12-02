/** Fired on `window` after the user changes runs (answers, cancels), so the nav badge refetches at once instead of at its next poll. */
export const RUNS_CHANGED_EVENT = "job-hunt:runs-changed";

export function announceRunsChanged() {
  window.dispatchEvent(new Event(RUNS_CHANGED_EVENT));
}

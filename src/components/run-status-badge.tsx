import type { RunStatus } from "@/runs/types";

export const RUN_STATUS_LABELS: Record<RunStatus, string> = {
  queued: "Queued",
  running: "Running",
  waiting: "Waiting for you",
  succeeded: "Succeeded",
  failed: "Failed",
  cancelled: "Cancelled",
  interrupted: "Interrupted",
};

/** Same tones as the application statuses: grey while waiting, the one hue while working, green or red at the end. */
const TONES: Record<RunStatus, string | undefined> = {
  queued: "outline",
  running: "hue",
  waiting: "hue",
  succeeded: "positive",
  failed: "negative",
  cancelled: "outline",
  interrupted: "negative",
};

/** An agent run's status. */
export function RunStatusBadge({ status }: { status: RunStatus }) {
  return (
    <span className="pill" data-tone={TONES[status]}>
      {RUN_STATUS_LABELS[status]}
    </span>
  );
}

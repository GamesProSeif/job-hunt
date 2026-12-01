import { STATUS_LABELS, type ApplicationStatus } from "@/applications/status";

/** Pale tint, dark ink of the same hue: grey while waiting, the one hue while in process, green or red at the end. */
const TONES: Record<ApplicationStatus, string | undefined> = {
  applied: undefined,
  screening: "hue",
  interview: "hue",
  offer: "positive",
  rejected: "negative",
  ghosted: "outline",
};

/** An application's pipeline status. */
export function StatusBadge({ status }: { status: ApplicationStatus }) {
  return (
    <span className="pill" data-tone={TONES[status]}>
      {STATUS_LABELS[status]}
    </span>
  );
}

/** An application not sent yet, which has no pipeline status. */
export function DraftBadge() {
  return (
    <span className="pill border border-dashed border-input" data-tone="outline">
      Draft
    </span>
  );
}

/** An application's pipeline status, or that it is a draft. */
export function ApplicationBadge({ status, draft }: { status: ApplicationStatus; draft: boolean }) {
  return draft ? <DraftBadge /> : <StatusBadge status={status} />;
}

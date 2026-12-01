/** The pipeline an application moves through, in order. Offer, rejected and ghosted are outcomes. */
export const APPLICATION_STATUSES = ["applied", "screening", "interview", "offer", "rejected", "ghosted"] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

/** Statuses an application can move to; "applied" is where every application starts, from its date applied. */
export const RECORDABLE_STATUSES = APPLICATION_STATUSES.filter((status) => status !== "applied");

/** Statuses after which there is nothing to follow up on. */
export const CLOSED_STATUSES: readonly ApplicationStatus[] = ["rejected", "ghosted"];

/** Statuses that mean the company responded: an application that ever reached one got a response. */
export const RESPONSE_STATUSES: readonly ApplicationStatus[] = ["screening", "interview", "offer"];

export const STATUS_LABELS: Record<ApplicationStatus, string> = {
  applied: "Applied",
  screening: "Screening",
  interview: "Interview",
  offer: "Offer",
  rejected: "Rejected",
  ghosted: "Ghosted",
};

export function isApplicationStatus(value: unknown): value is ApplicationStatus {
  return APPLICATION_STATUSES.includes(value as ApplicationStatus);
}

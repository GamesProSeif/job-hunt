import { and, asc, eq, isNotNull, isNull, lte } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { applications, applicationStatusChanges } from "@/db/schema";
import { ApplicationNotFoundError, selectApplications, toApplication, type Application } from "./applications";
import { CLOSED_STATUSES, RECORDABLE_STATUSES, STATUS_LABELS, type ApplicationStatus } from "./status";

/** One step in an application's history. The first, "applied", comes from the application and has no `recordedAt`. */
export type StatusHistoryEntry = {
  /** The recorded change's id, for removing it; null for the first entry, which comes from the application. */
  id: number | null;
  status: ApplicationStatus;
  /** ISO date. */
  changedOn: string;
  note: string | null;
  recordedAt: Date | null;
};

export type StatusChangeInput = {
  status: ApplicationStatus;
  /** ISO date, e.g. "2026-11-30". */
  changedOn: string;
  note?: string | null;
};

export type StatusChangeField = keyof StatusChangeInput;
export type StatusChangeIssue = { field: StatusChangeField; message: string };

/** The status change failed validation; `issues` names each offending field. Nothing was saved. */
export class StatusChangeValidationError extends Error {
  readonly issues: StatusChangeIssue[];

  constructor(issues: StatusChangeIssue[]) {
    super(`Invalid status change:\n${issues.map((i) => `  ${i.field}: ${i.message}`).join("\n")}`);
    this.name = "StatusChangeValidationError";
    this.issues = issues;
  }
}

const statusChangeSchema = z.object({
  status: z.enum(RECORDABLE_STATUSES, { error: `Pick a status: ${RECORDABLE_STATUSES.join(", ")}.` }),
  changedOn: z.iso.date({ error: "Enter the date as YYYY-MM-DD." }),
  note: z
    .string()
    .trim()
    .nullish()
    .transform((note) => note || null),
});

function getAppliedOn(db: Db, id: number): string {
  const application = db
    .select({ appliedOn: applications.appliedOn })
    .from(applications)
    .where(eq(applications.id, id))
    .get();
  if (!application) throw new ApplicationNotFoundError(id);
  return application.appliedOn;
}

function isDraft(db: Db, id: number): boolean {
  return db.select({ draft: applications.draft }).from(applications).where(eq(applications.id, id)).get()?.draft ?? false;
}

/**
 * Record that an application moved to a status on a day, and make the latest status by date its current one.
 * Throws `StatusChangeValidationError` for an unknown status (or "applied", where every application starts), a bad date or
 * one before the date applied, a status the entry just before or after it by date already has, or a draft (submit it first);
 * `ApplicationNotFoundError` for an unknown application.
 */
export function recordStatusChange(db: Db, applicationId: number, input: StatusChangeInput): void {
  const parsed = statusChangeSchema.safeParse(input);
  if (!parsed.success) {
    throw new StatusChangeValidationError(
      parsed.error.issues.map((issue) => ({ field: issue.path[0] as StatusChangeField, message: issue.message })),
    );
  }
  const change = parsed.data;
  db.transaction((tx) => {
    const history = listStatusHistory(tx, applicationId);
    if (isDraft(tx, applicationId)) {
      throw new StatusChangeValidationError([
        { field: "status", message: "Submit the application before moving it through the pipeline." },
      ]);
    }
    const appliedOn = history[0].changedOn;
    if (change.changedOn < appliedOn) {
      throw new StatusChangeValidationError([
        { field: "changedOn", message: `Pick a date on or after the date applied, ${appliedOn}.` },
      ]);
    }
    // The change goes after every entry on or before its date (it was recorded last).
    const nextIndex = history.findIndex((entry) => entry.changedOn > change.changedOn);
    const previous = history[(nextIndex === -1 ? history.length : nextIndex) - 1];
    const next = nextIndex === -1 ? undefined : history[nextIndex];
    const repeated = [previous, next].find((entry) => entry?.status === change.status);
    if (repeated) {
      throw new StatusChangeValidationError([
        { field: "status", message: `The application is already at ${STATUS_LABELS[change.status]} on ${repeated.changedOn}.` },
      ]);
    }
    tx.insert(applicationStatusChanges).values({ applicationId, ...change }).run();
    // Only a change that is now the latest by date moves the current status.
    tx.update(applications)
      .set({ ...(!next && { status: change.status }), updatedAt: new Date() })
      .where(eq(applications.id, applicationId))
      .run();
  });
}

/** An application's statuses, oldest first, starting with "applied" on the date applied. */
export function listStatusHistory(db: Db, applicationId: number): StatusHistoryEntry[] {
  const appliedOn = getAppliedOn(db, applicationId);
  const changes = db
    .select({
      id: applicationStatusChanges.id,
      status: applicationStatusChanges.status,
      changedOn: applicationStatusChanges.changedOn,
      note: applicationStatusChanges.note,
      recordedAt: applicationStatusChanges.recordedAt,
    })
    .from(applicationStatusChanges)
    .where(eq(applicationStatusChanges.applicationId, applicationId))
    .orderBy(asc(applicationStatusChanges.changedOn), asc(applicationStatusChanges.id))
    .all();
  return [{ id: null, status: "applied", changedOn: appliedOn, note: null, recordedAt: null }, ...changes];
}

/** The application has no recorded status change with this id. Nothing was removed. */
export class StatusChangeNotFoundError extends Error {
  constructor(
    readonly applicationId: number,
    readonly changeId: number,
  ) {
    super(`Application ${applicationId} has no status change with id ${changeId}`);
    this.name = "StatusChangeNotFoundError";
  }
}

/** Removing the status change would leave the same status twice in a row in the history. Nothing was removed. */
export class StatusChangeRemovalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StatusChangeRemovalError";
  }
}

/**
 * Remove a status change recorded by mistake, and make the latest remaining status by date the current one. To correct
 * a change, remove it and record the right one. Throws `StatusChangeRemovalError` when the entries either side of it
 * have the same status (remove one of those first), `StatusChangeNotFoundError` when the application has no such
 * change, and `ApplicationNotFoundError` for an unknown application.
 */
export function removeStatusChange(db: Db, applicationId: number, changeId: number): void {
  db.transaction((tx) => {
    const history = listStatusHistory(tx, applicationId);
    const index = history.findIndex((entry) => entry.id === changeId);
    if (index === -1) throw new StatusChangeNotFoundError(applicationId, changeId);
    const [previous, next] = [history[index - 1], history[index + 1]];
    if (next && previous.status === next.status) {
      throw new StatusChangeRemovalError(
        `Removing it would leave ${STATUS_LABELS[next.status]} twice in a row (${previous.changedOn} and ${next.changedOn}); remove one of those first.`,
      );
    }
    tx.delete(applicationStatusChanges).where(eq(applicationStatusChanges.id, changeId)).run();
    const remaining = history.filter((entry) => entry.id !== changeId);
    tx.update(applications)
      .set({ status: remaining[remaining.length - 1].status, updatedAt: new Date() })
      .where(eq(applications.id, applicationId))
      .run();
  });
}

function updateOrThrow(db: Db, id: number, values: Partial<typeof applications.$inferInsert>): void {
  const updated = db
    .update(applications)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(applications.id, id))
    .returning({ id: applications.id })
    .get();
  if (!updated) throw new ApplicationNotFoundError(id);
}

/** Replace an application's notes (trimmed). Throws `ApplicationNotFoundError` for an unknown application. */
export function setApplicationNotes(db: Db, applicationId: number, notes: string): void {
  updateOrThrow(db, applicationId, { notes: notes.trim() });
}

/** The follow-up date is not a real date. Nothing was saved. */
export class FollowUpValidationError extends Error {
  constructor(readonly value: string) {
    super(`"${value}" is not a date; enter the follow-up date as YYYY-MM-DD.`);
    this.name = "FollowUpValidationError";
  }
}

/**
 * Set the day to follow up on an application (an ISO date), or clear it with null. Throws `FollowUpValidationError` for
 * an impossible date, `ApplicationNotFoundError` for an unknown application.
 */
export function setFollowUp(db: Db, applicationId: number, followUpOn: string | null): void {
  if (followUpOn !== null && !z.iso.date().safeParse(followUpOn).success) throw new FollowUpValidationError(followUpOn);
  updateOrThrow(db, applicationId, { followUpOn });
}

/** Whether an application needs following up by `today` (an ISO date): never once it is closed (rejected, ghosted). */
export function followUpState(
  application: Pick<Application, "followUpOn" | "status">,
  today: string,
): "overdue" | "today" | null {
  const { followUpOn, status } = application;
  if (followUpOn === null || followUpOn > today || CLOSED_STATUSES.includes(status)) return null;
  return followUpOn < today ? "overdue" : "today";
}

/** An application due for follow-up; `overdue` when its follow-up day has passed. */
export type DueFollowUp = Application & { followUpOn: string; overdue: boolean };

/**
 * Applications to follow up on by `today` (an ISO date): overdue ones first, oldest first, then today's. Closed
 * applications (rejected, ghosted) and archived ones are left out, whatever their follow-up date (see `followUpState`).
 */
export function listDueFollowUps(db: Db, today: string): DueFollowUp[] {
  return selectApplications(db)
    .where(and(isNotNull(applications.followUpOn), lte(applications.followUpOn, today), isNull(applications.archivedAt)))
    .orderBy(asc(applications.followUpOn), asc(applications.id))
    .all()
    .map(toApplication)
    .flatMap((application) => {
      const state = followUpState(application, today);
      return state ? [{ ...application, followUpOn: application.followUpOn!, overdue: state === "overdue" }] : [];
    });
}

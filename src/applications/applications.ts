import { and, asc, desc, eq, gte, isNotNull, isNull, lte, min, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { applications, applicationStatusChanges, cvVersions, lockedCvVersions } from "@/db/schema";
import { CvVersionNotFoundError } from "@/cv/manage-versions";
import { getCvVersion } from "@/cv/versions";
import { isApplicationStatus, type ApplicationStatus } from "./status";

export type ApplicationRow = typeof applications.$inferSelect;

/** An application with the name of the CV version it used, if any. */
export type Application = ApplicationRow & { cvVersion: { id: number; name: string } | null };

/** What the user records about an application; text is trimmed, a blank posting URL means none. */
export type ApplicationInput = {
  company: string;
  position: string;
  postingUrl?: string | null;
  channel: string;
  /** ISO date, e.g. "2026-11-30". */
  appliedOn: string;
  jobDescription?: string;
  cvVersionId?: number | null;
};

export type ApplicationField = keyof ApplicationInput;
export type ApplicationIssue = { field: ApplicationField; message: string };

/** The application failed validation; `issues` names each offending field. Nothing was saved. */
export class ApplicationValidationError extends Error {
  readonly issues: ApplicationIssue[];

  constructor(issues: ApplicationIssue[]) {
    super(`Invalid application:\n${issues.map((i) => `  ${i.field}: ${i.message}`).join("\n")}`);
    this.name = "ApplicationValidationError";
    this.issues = issues;
  }
}

/** The application was already submitted; only a draft can be submitted. Nothing was changed. */
export class NotADraftError extends Error {
  constructor(readonly id: number) {
    super(`Application ${id} was already submitted`);
    this.name = "NotADraftError";
  }
}

/** There is no application with this id. */
export class ApplicationNotFoundError extends Error {
  constructor(readonly id: number) {
    super(`No application with id ${id}`);
    this.name = "ApplicationNotFoundError";
  }
}

const required = (what: string) => z.string().trim().min(1, `Give the ${what}.`);

const applicationSchema = z.object({
  company: required("company"),
  position: required("position"),
  postingUrl: z
    .string()
    .trim()
    .nullish()
    .transform((url) => url || null)
    .pipe(z.url({ protocol: /^https?$/, error: "Enter the posting's full URL, starting with https://." }).nullable()),
  channel: required("channel you applied through"),
  appliedOn: z.iso.date({ error: "Enter the date applied as YYYY-MM-DD." }),
  jobDescription: z.string().trim().optional().default(""),
  cvVersionId: z.number().int().positive().nullish().transform((id) => id ?? null),
});

type ApplicationValues = z.output<typeof applicationSchema>;

/** Validate input, and check the CV version it names exists. */
function validate(db: Db, input: ApplicationInput): ApplicationValues {
  const parsed = applicationSchema.safeParse(input);
  if (!parsed.success) {
    throw new ApplicationValidationError(
      parsed.error.issues.map((issue) => ({ field: issue.path[0] as ApplicationField, message: issue.message })),
    );
  }
  const { cvVersionId } = parsed.data;
  if (cvVersionId !== null && !getCvVersion(db, cvVersionId)) throw new CvVersionNotFoundError(cvVersionId);
  return parsed.data;
}

/** Lock a CV version for good, e.g. because an application links it: it is the CV that was sent. */
export function lockCvVersion(db: Db, cvVersionId: number | null): void {
  if (cvVersionId === null) return;
  db.insert(lockedCvVersions).values({ cvVersionId }).onConflictDoNothing().run();
}

/**
 * Record an application, locking its CV version. With `draft`, record it as not sent yet: its date applied is the day
 * drafted, and its CV version stays unlocked until `submitApplication`. Throws `ApplicationValidationError` for invalid
 * fields, `CvVersionNotFoundError` for an unknown CV version.
 */
export function createApplication(db: Db, input: ApplicationInput, { draft = false }: { draft?: boolean } = {}): ApplicationRow {
  const values = validate(db, input);
  return db.transaction((tx) => {
    if (!draft) lockCvVersion(tx, values.cvVersionId);
    return tx.insert(applications).values({ ...values, draft }).returning().get();
  });
}

/**
 * Mark a draft as sent on `appliedOn` (an ISO date), locking its CV version: from now on it counts in the stats and
 * moves through the pipeline. Throws `ApplicationValidationError` for a bad date, `NotADraftError` when it was already
 * submitted, `ApplicationNotFoundError` for an unknown id.
 */
export function submitApplication(db: Db, id: number, appliedOn: string): ApplicationRow {
  if (!z.iso.date().safeParse(appliedOn).success) {
    throw new ApplicationValidationError([{ field: "appliedOn", message: "Enter the date applied as YYYY-MM-DD." }]);
  }
  return db.transaction((tx) => {
    const existing = tx.select({ draft: applications.draft }).from(applications).where(eq(applications.id, id)).get();
    if (!existing) throw new ApplicationNotFoundError(id);
    if (!existing.draft) throw new NotADraftError(id);
    const submitted = tx
      .update(applications)
      .set({ draft: false, appliedOn, updatedAt: new Date() })
      .where(eq(applications.id, id))
      .returning()
      .get();
    lockCvVersion(tx, submitted.cvVersionId);
    return submitted;
  });
}

/** Select applications with their CV version; map each row with `toApplication`. */
export function selectApplications(db: Db) {
  return db
    .select({ application: applications, cvVersion: { id: cvVersions.id, name: cvVersions.name } })
    .from(applications)
    .leftJoin(cvVersions, eq(applications.cvVersionId, cvVersions.id));
}

export function toApplication(row: { application: ApplicationRow; cvVersion: Application["cvVersion"] }): Application {
  return { ...row.application, cvVersion: row.cvVersion };
}

export function getApplication(db: Db, id: number): Application | undefined {
  const row = selectApplications(db).where(eq(applications.id, id)).get();
  return row && toApplication(row);
}

/** Look up an application by an id taken from a URL; undefined unless it is a whole number of an existing one. */
export function findApplication(db: Db, id: string): Application | undefined {
  return /^\d+$/.test(id) ? getApplication(db, Number(id)) : undefined;
}

export const APPLICATION_SORTS = ["company", "position", "channel", "appliedOn"] as const;
export type ApplicationSort = (typeof APPLICATION_SORTS)[number];
export type SortOrder = "asc" | "desc";

/** The list's sort when none is chosen. */
export const DEFAULT_APPLICATION_SORT: ApplicationSort = "appliedOn";

/** Dates start newest first; text starts A to Z. */
export function defaultSortOrder(sort: ApplicationSort): SortOrder {
  return sort === "appliedOn" ? "desc" : "asc";
}

/** Which applications the list shows, and in what order. Dates are ISO dates and inclusive. */
export type ApplicationQuery = {
  /** Part of the company name, in any case. */
  company?: string;
  channel?: string;
  /** A pipeline status; only submitted applications have one, so drafts are left out. */
  status?: ApplicationStatus;
  /** True for drafts only, false for submitted applications only. */
  draft?: boolean;
  /** True for archived applications only; otherwise archived ones are left out. */
  archived?: boolean;
  from?: string;
  to?: string;
  sort?: ApplicationSort;
  order?: SortOrder;
};

/**
 * Applications matching the query, newest first by default (see `defaultSortOrder`). Ties are broken by date (newest first,
 * or in the chosen direction when sorting by date) and then by the order they were recorded.
 */
export function listApplications(db: Db, query: ApplicationQuery): Application[] {
  const filters: (SQL | undefined)[] = [
    query.company ? sql`instr(lower(${applications.company}), lower(${query.company})) > 0` : undefined,
    query.channel ? sql`lower(${applications.channel}) = lower(${query.channel})` : undefined,
    query.status ? and(eq(applications.status, query.status), eq(applications.draft, false)) : undefined,
    query.draft !== undefined ? eq(applications.draft, query.draft) : undefined,
    query.archived ? isNotNull(applications.archivedAt) : isNull(applications.archivedAt),
    query.from ? gte(applications.appliedOn, query.from) : undefined,
    query.to ? lte(applications.appliedOn, query.to) : undefined,
  ];
  const sort = query.sort ?? DEFAULT_APPLICATION_SORT;
  const direction = (query.order ?? defaultSortOrder(sort)) === "asc" ? asc : desc;
  const byDate = sort === "appliedOn" ? direction : desc;
  const primary = { company: applications.company, position: applications.position, channel: applications.channel };
  return selectApplications(db)
    .where(and(...filters))
    .orderBy(
      ...(sort === "appliedOn" ? [] : [direction(sql`lower(${primary[sort]})`)]),
      byDate(applications.appliedOn),
      byDate(applications.id),
    )
    .all()
    .map(toApplication);
}

/** Every channel an application was recorded with, alphabetically, one spelling per channel whatever its case. */
export function listApplicationChannels(db: Db): string[] {
  const folded = sql`lower(${applications.channel})`;
  return db
    .select({ channel: sql<string>`min(${applications.channel})` })
    .from(applications)
    .groupBy(folded)
    .orderBy(asc(folded))
    .all()
    .map((row) => row.channel);
}

type SearchParams = Record<string, string | string[] | undefined>;

/** Read the list's query from URL search params, dropping blank, malformed or unknown values. */
export function parseApplicationQuery(params: SearchParams): ApplicationQuery {
  const value = (key: string) => {
    const raw = params[key];
    return (Array.isArray(raw) ? raw[0] : raw)?.trim() || undefined;
  };
  const date = (key: string) => {
    const raw = value(key);
    return raw && z.iso.date().safeParse(raw).success ? raw : undefined;
  };
  const sort = value("sort");
  const order = value("order");
  const status = value("status");
  const query: ApplicationQuery = {
    company: value("company"),
    channel: value("channel"),
    // The status filter offers "draft" alongside the pipeline statuses.
    status: isApplicationStatus(status) ? status : undefined,
    draft: status === "draft" ? true : undefined,
    archived: value("archived") === "1" ? true : undefined,
    from: date("from"),
    to: date("to"),
    sort: APPLICATION_SORTS.find((s) => s === sort),
    order: order === "asc" || order === "desc" ? order : undefined,
  };
  return Object.fromEntries(Object.entries(query).filter(([, v]) => v !== undefined));
}

/**
 * Replace an application's fields, locking its CV version unless it is a draft (a version it linked before stays locked).
 * Throws as `createApplication` does (and for a date applied after its first status change), and
 * `ApplicationNotFoundError` for an unknown id.
 */
export function updateApplication(db: Db, id: number, input: ApplicationInput): ApplicationRow {
  const values = validate(db, input);
  return db.transaction((tx) => {
    const { firstChange } = tx
      .select({ firstChange: min(applicationStatusChanges.changedOn) })
      .from(applicationStatusChanges)
      .where(eq(applicationStatusChanges.applicationId, id))
      .get()!;
    if (firstChange !== null && values.appliedOn > firstChange) {
      throw new ApplicationValidationError([
        { field: "appliedOn", message: `The status changed on ${firstChange}; the date applied cannot be later.` },
      ]);
    }
    const updated = tx
      .update(applications)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(applications.id, id))
      .returning()
      .get();
    if (!updated) throw new ApplicationNotFoundError(id);
    if (!updated.draft) lockCvVersion(tx, values.cvVersionId);
    return updated;
  });
}

/**
 * Archive an application, clearing it out of the list (it still counts in the stats, and keeps its history), or bring
 * it back with `archived` false. Throws `ApplicationNotFoundError` for an unknown id.
 */
export function setApplicationArchived(db: Db, id: number, archived: boolean): void {
  const now = new Date();
  const updated = db
    .update(applications)
    .set({ archivedAt: archived ? now : null, updatedAt: now })
    .where(eq(applications.id, id))
    .returning({ id: applications.id })
    .get();
  if (!updated) throw new ApplicationNotFoundError(id);
}

/** Today's date on this machine, as an ISO date: the default date applied. */
export function todayIsoDate(now = new Date()): string {
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
}

/** Make `cvVersionId` the CV version an application uses, locking it unless the application is a draft. Throws `ApplicationNotFoundError` for an unknown id. */
export function linkCvVersion(db: Db, applicationId: number, cvVersionId: number): void {
  db.transaction((tx) => {
    const updated = tx
      .update(applications)
      .set({ cvVersionId, updatedAt: new Date() })
      .where(eq(applications.id, applicationId))
      .returning({ draft: applications.draft })
      .get();
    if (!updated) throw new ApplicationNotFoundError(applicationId);
    if (!updated.draft) lockCvVersion(tx, cvVersionId);
  });
}

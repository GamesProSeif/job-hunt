import { and, asc, count, desc, eq, gte, inArray, lte, sql, sum } from "drizzle-orm";
import type { Db } from "@/db/client";
import { applications, applicationStatusChanges, cvVersions } from "@/db/schema";
import { APPLICATION_STATUSES, RESPONSE_STATUSES, type ApplicationStatus } from "@/applications/status";
import { getWeeklyTarget } from "./weekly-target";

/** How many applications were made in the week starting on `weekStart` (a Monday, as an ISO date). */
export type WeekCount = { weekStart: string; count: number };

/** How many applications are currently at `status`. */
export type StatusCount = { status: ApplicationStatus; count: number };

/** Of `applied` applications, how many got a response (`responded`), and that as a share from 0 to 1. */
export type ResponseRate = { applied: number; responded: number; rate: number };

/** How the job search is going: see `getDashboardStats`. */
export type DashboardStats = {
  /** How many applications a week the user aims for. */
  weeklyTarget: number;
  /** The last few weeks, oldest first, ending with the week `today` is in; weeks with no applications count 0. */
  weeks: WeekCount[];
  /** Every status, in pipeline order, with how many applications are at it now. */
  statuses: StatusCount[];
  /** Response rate per channel, most applications first. */
  byChannel: (ResponseRate & { channel: string })[];
  /** Response rate per CV version sent, most applications first; applications sent without one come last. */
  byCvVersion: (ResponseRate & { cvVersion: { id: number; name: string } | null })[];
};

/** Which day the dashboard is for, and how many weeks back it looks. */
export type DashboardOptions = {
  /** ISO date the dashboard is for. */
  today: string;
  /** How many weeks to show, this week included. */
  weeks?: number;
};

/** Weeks the weekly chart shows by default: about a quarter. */
export const DEFAULT_DASHBOARD_WEEKS = 12;

/** Drafts have not been sent, so the stats leave them out until they are submitted. */
const submitted = eq(applications.draft, false);

const DAY_MS = 24 * 60 * 60 * 1000;

function addDays(isoDate: string, days: number): string {
  return new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** The Monday of the week an ISO date falls in. */
function weekStartOf(isoDate: string): string {
  const weekday = new Date(`${isoDate}T00:00:00Z`).getUTCDay(); // 0 is Sunday
  return addDays(isoDate, -((weekday + 6) % 7));
}

function applicationsPerWeek(db: Db, today: string, weekCount: number): WeekCount[] {
  const thisWeek = weekStartOf(today);
  const weekStarts = Array.from({ length: weekCount }, (_, i) => addDays(thisWeek, (i - weekCount + 1) * 7));
  const counts = new Map(weekStarts.map((weekStart) => [weekStart, 0]));
  const dates = db
    .select({ appliedOn: applications.appliedOn })
    .from(applications)
    .where(and(submitted, gte(applications.appliedOn, weekStarts[0]), lte(applications.appliedOn, addDays(thisWeek, 6))))
    .all();
  for (const { appliedOn } of dates) {
    const weekStart = weekStartOf(appliedOn);
    counts.set(weekStart, counts.get(weekStart)! + 1);
  }
  return weekStarts.map((weekStart) => ({ weekStart, count: counts.get(weekStart)! }));
}

function statusBreakdown(db: Db): StatusCount[] {
  const rows = db
    .select({ status: applications.status, count: count() })
    .from(applications)
    .where(submitted)
    .groupBy(applications.status)
    .all();
  const counts = new Map(rows.map((row) => [row.status, row.count]));
  return APPLICATION_STATUSES.map((status) => ({ status, count: counts.get(status) ?? 0 }));
}

/** 1 when the application reached screening or beyond at any point in its history, else 0. */
const reachedScreening = sql<number>`exists (
  select 1 from ${applicationStatusChanges}
  where ${applicationStatusChanges.applicationId} = ${applications.id}
    and ${inArray(applicationStatusChanges.status, [...RESPONSE_STATUSES])}
)`;

function toResponseRate(row: { applied: number; responded: string | number | null }): ResponseRate {
  const responded = Number(row.responded ?? 0);
  return { applied: row.applied, responded, rate: row.applied === 0 ? 0 : responded / row.applied };
}

function responseRateByChannel(db: Db): DashboardStats["byChannel"] {
  // Channels that differ only in case are one channel, as in the applications list's channel filter.
  const folded = sql`lower(${applications.channel})`;
  return db
    .select({ channel: sql<string>`min(${applications.channel})`, applied: count(), responded: sum(reachedScreening) })
    .from(applications)
    .where(submitted)
    .groupBy(folded)
    .orderBy(desc(count()), asc(folded))
    .all()
    .map(({ channel, ...row }) => ({ channel, ...toResponseRate(row) }));
}

function responseRateByCvVersion(db: Db): DashboardStats["byCvVersion"] {
  return db
    .select({
      id: applications.cvVersionId,
      name: cvVersions.name,
      applied: count(),
      responded: sum(reachedScreening),
    })
    .from(applications)
    .leftJoin(cvVersions, eq(applications.cvVersionId, cvVersions.id))
    .where(submitted)
    .groupBy(applications.cvVersionId)
    .orderBy(sql`${applications.cvVersionId} is null`, desc(count()), asc(applications.cvVersionId))
    .all()
    .map(({ id, name, ...row }) => ({ cvVersion: id === null ? null : { id, name: name! }, ...toResponseRate(row) }));
}

/** How the job search is going, as of `today`. */
export function getDashboardStats(db: Db, { today, weeks = DEFAULT_DASHBOARD_WEEKS }: DashboardOptions): DashboardStats {
  return {
    weeklyTarget: getWeeklyTarget(db),
    weeks: applicationsPerWeek(db, today, weeks),
    statuses: statusBreakdown(db),
    byChannel: responseRateByChannel(db),
    byCvVersion: responseRateByCvVersion(db),
  };
}

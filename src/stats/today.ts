import { and, count, desc, eq, gte, inArray, isNull, lte } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { Db } from "@/db/client";
import { applications } from "@/db/schema";
import { listDueFollowUps, type DueFollowUp } from "@/applications/pipeline";
import { getLatestLeadsRun, listLeads, type Lead, type LeadsRun } from "@/leads/runs";
import { getWeeklyTarget } from "./weekly-target";

/** One day of this week and how many applications were sent on it. */
export type DayCount = { date: string; count: number };

/** A draft application waiting to be finished and sent. */
export type WaitingDraft = { id: number; company: string; position: string; createdAt: Date };

/** What the Today screen shows: how many applications went out today, and what to apply to next. */
export type TodaySummary = {
  /** The ISO date the summary is for. */
  today: string;
  /** Applications sent today. Archived ones count, as they do in the stats. */
  sentToday: number;
  /** Monday to Sunday of the week `today` is in, with how many applications were sent each day. */
  week: DayCount[];
  /** Applications sent this week: the sum of `week`. */
  sentThisWeek: number;
  weeklyTarget: number;
  /** Applications still to send this week to reach the target; 0 once it is reached. */
  leftThisWeek: number;
  /** Sent applications not archived that are still at "applied": no reply yet. */
  awaitingReply: number;
  /** Sent applications not archived at screening, interview or offer. */
  inProcess: number;
  /** Drafts not archived, newest first, at most `limit`. */
  drafts: WaitingDraft[];
  /** Every draft not archived, beyond the ones listed. */
  draftCount: number;
  /** Applications due for follow-up today or overdue. */
  followUps: DueFollowUp[];
  /** Leads not yet applied to or dismissed, best fit first, at most `limit`. */
  nextLeads: Lead[];
  /** Every lead not yet applied to or dismissed, beyond the ones listed. */
  openLeadCount: number;
  /** The most recent leads search, if there has been one. */
  latestRun: LeadsRun | undefined;
};

const DAY_MS = 24 * 60 * 60 * 1000;

function addDays(isoDate: string, days: number): string {
  return new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** The Monday of the week an ISO date falls in. */
export function mondayOf(isoDate: string): string {
  const weekday = new Date(`${isoDate}T00:00:00Z`).getUTCDay(); // 0 is Sunday
  return addDays(isoDate, -((weekday + 6) % 7));
}

/** How many applications went out on `today` and this week, and the drafts, follow-ups and leads waiting. */
export function getTodaySummary(db: Db, { today, limit = 5 }: { today: string; limit?: number }): TodaySummary {
  const monday = mondayOf(today);
  const dates = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const counts = new Map(dates.map((date) => [date, 0]));
  const sent = db
    .select({ appliedOn: applications.appliedOn })
    .from(applications)
    .where(and(eq(applications.draft, false), gte(applications.appliedOn, dates[0]), lte(applications.appliedOn, dates[6])))
    .all();
  for (const { appliedOn } of sent) counts.set(appliedOn, counts.get(appliedOn)! + 1);
  const week = dates.map((date) => ({ date, count: counts.get(date)! }));
  const sentThisWeek = week.reduce((sum, day) => sum + day.count, 0);
  const weeklyTarget = getWeeklyTarget(db);

  const waitingDrafts = and(eq(applications.draft, true), isNull(applications.archivedAt));
  const drafts = db
    .select({ id: applications.id, company: applications.company, position: applications.position, createdAt: applications.createdAt })
    .from(applications)
    .where(waitingDrafts)
    .orderBy(desc(applications.createdAt), desc(applications.id))
    .limit(limit)
    .all();
  const draftCount = db.select({ n: count() }).from(applications).where(waitingDrafts).get()!.n;

  const active = and(eq(applications.draft, false), isNull(applications.archivedAt));
  const countWhere = (status: SQL) => db.select({ n: count() }).from(applications).where(and(active, status)).get()!.n;

  const openLeads = listLeads(db).filter((lead) => lead.applicationId === null);

  return {
    today,
    sentToday: counts.get(today)!,
    week,
    sentThisWeek,
    weeklyTarget,
    leftThisWeek: Math.max(weeklyTarget - sentThisWeek, 0),
    awaitingReply: countWhere(eq(applications.status, "applied")),
    inProcess: countWhere(inArray(applications.status, ["screening", "interview", "offer"])),
    drafts,
    draftCount,
    followUps: listDueFollowUps(db, today),
    nextLeads: openLeads.slice(0, limit),
    openLeadCount: openLeads.length,
    latestRun: getLatestLeadsRun(db),
  };
}

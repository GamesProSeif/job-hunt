import { sql } from "drizzle-orm";
import { check, index, integer, sqliteTable, text, type AnySQLiteColumn } from "drizzle-orm/sqlite-core";
import type { Cv } from "@/cv/schema";
import type { ApplicationStatus } from "@/applications/status";
import type { CoverLetter } from "@/cover-letters/schema";
import type { AiAtsResult } from "@/tailoring/ai-ats-schema";
import type { LocationTarget } from "@/leads/locations";
import type { DroppedLead, LeadRunStatus, WorkMode } from "@/leads/schema";
import type { LeadRunProgress } from "@/leads/progress";

/**
 * A CV version: a complete, structured CV. A version made from another records it as its parent; one cut from the
 * master profile records that with `fromMasterProfile` instead (never both).
 */
export const cvVersions = sqliteTable("cv_versions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  targetRole: text("target_role"),
  parentId: integer("parent_id").references((): AnySQLiteColumn => cvVersions.id),
  fromMasterProfile: integer("from_master_profile", { mode: "boolean" }).notNull().default(false),
  cv: text("cv", { mode: "json" }).$type<Cv>().notNull(),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .default(sql`(unixepoch())`),
});

/**
 * The master profile: the person's complete record in the CV schema, with no page limit. One row (id 1), edited in
 * place; never sent, locked or versioned. See ADR-0004.
 */
export const masterProfile = sqliteTable(
  "master_profile",
  {
    id: integer("id").primaryKey(),
    cv: text("cv", { mode: "json" }).$type<Cv>().notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (table) => [check("master_profile_single_row", sql`${table.id} = 1`)],
);

/** An application: one job applied for, with the CV version sent. Linking a CV version locks it (see `lockedCvVersions`). */
export const applications = sqliteTable(
  "applications",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    company: text("company").notNull(),
    position: text("position").notNull(),
    postingUrl: text("posting_url"),
    channel: text("channel").notNull(),
    /**
     * The day applied, as an ISO date ("2026-11-30"), so it sorts as text and has no time zone. For a draft, the day it
     * was drafted, until it is submitted.
     */
    appliedOn: text("applied_on").notNull(),
    /**
     * Not sent yet (e.g. made from a lead): left out of stats, has no pipeline moves, and does not lock its CV version
     * until it is submitted.
     */
    draft: integer("draft", { mode: "boolean" }).notNull().default(false),
    /**
     * When the user archived it, to clear it out of the applications list; null while active. Archived applications
     * still count in the stats (they were sent) but are not due for follow-up.
     */
    archivedAt: integer("archived_at", { mode: "timestamp" }),
    jobDescription: text("job_description").notNull().default(""),
    cvVersionId: integer("cv_version_id").references(() => cvVersions.id),
    /** Where the application is in the pipeline: the latest status change's status, or "applied" before any. */
    status: text("status").$type<ApplicationStatus>().notNull().default("applied"),
    notes: text("notes").notNull().default(""),
    /** The day to follow up, as an ISO date; null when none is set. */
    followUpOn: text("follow_up_on"),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (table) => [
    index("applications_cv_version_id_idx").on(table.cvVersionId),
    index("applications_status_idx").on(table.status),
    index("applications_follow_up_on_idx").on(table.followUpOn),
  ],
);

/**
 * An application's moves through the pipeline after it was applied for. The first status, "applied" on the date applied,
 * is implied by the application itself, so it follows edits to that date.
 */
export const applicationStatusChanges = sqliteTable(
  "application_status_changes",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    applicationId: integer("application_id")
      .notNull()
      .references(() => applications.id),
    status: text("status").$type<ApplicationStatus>().notNull(),
    /** The day the status changed, as an ISO date. */
    changedOn: text("changed_on").notNull(),
    note: text("note"),
    recordedAt: integer("recorded_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (table) => [index("application_status_changes_application_id_idx").on(table.applicationId)],
);

/**
 * CV versions an application has ever linked. A locked version is fixed for good, even if the application
 * later links another one, because it is the CV that was sent. A trigger refuses in-place updates to it.
 */
export const lockedCvVersions = sqliteTable("locked_cv_versions", {
  cvVersionId: integer("cv_version_id")
    .primaryKey()
    .references(() => cvVersions.id),
  lockedAt: integer("locked_at", { mode: "timestamp" })
    .notNull()
    .default(sql`(unixepoch())`),
});

/** An application's cover letter: at most one per application. Its header comes from the application's CV version. */
export const coverLetters = sqliteTable("cover_letters", {
  applicationId: integer("application_id")
    .primaryKey()
    .references(() => applications.id, { onDelete: "cascade" }),
  letter: text("letter", { mode: "json" }).$type<CoverLetter>().notNull(),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .default(sql`(unixepoch())`),
  updatedAt: integer("updated_at", { mode: "timestamp" })
    .notNull()
    .default(sql`(unixepoch())`),
});

/** App settings the user can change, one row per setting, each value stored as JSON. */
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value", { mode: "json" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp" })
    .notNull()
    .default(sql`(unixepoch())`),
});

/**
 * Claude's AI ATS check of an application's CV version against its job description: the requirements it found met
 * or missing. Separate from the rule-based ATS check, which is computed, not stored. The latest check is current.
 */
export const aiAtsChecks = sqliteTable(
  "ai_ats_checks",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    applicationId: integer("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    cvVersionId: integer("cv_version_id")
      .notNull()
      .references(() => cvVersions.id),
    result: text("result", { mode: "json" }).$type<AiAtsResult>().notNull(),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (table) => [index("ai_ats_checks_application_id_idx").on(table.applicationId)],
);

/** The leads search's preferences: a single row (id 1), created with defaults on first save. */
export const searchPreferences = sqliteTable("search_preferences", {
  id: integer("id").primaryKey(),
  targetRoles: text("target_roles", { mode: "json" }).$type<string[]>().notNull(),
  /** Where the person looks for work, most preferred first. Never empty once saved. */
  locationTargets: text("location_targets", { mode: "json" }).$type<LocationTarget[]>().notNull().default(sql`'[]'`),
  /** The user's time zone, e.g. "Europe/London"; leads should overlap its working hours. */
  timezone: text("timezone").notNull(),
  excludedCompanies: text("excluded_companies", { mode: "json" }).$type<string[]>().notNull(),
  /** The CV version the agent matches leads against; null for the newest version. */
  baseCvVersionId: integer("base_cv_version_id").references(() => cvVersions.id, { onDelete: "set null" }),
  updatedAt: integer("updated_at", { mode: "timestamp" })
    .notNull()
    .default(sql`(unixepoch())`),
});

/** One run of the leads agent: its status, and what it found, dropped, or failed with. */
export const leadRuns = sqliteTable("lead_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  status: text("status").$type<LeadRunStatus>().notNull(),
  startedAt: integer("started_at", { mode: "timestamp" }).notNull(),
  finishedAt: integer("finished_at", { mode: "timestamp" }),
  /** Why the run failed; null unless it did. */
  error: text("error"),
  /** Leads the agent returned that passed validation (new or already known). */
  leadsFound: integer("leads_found").notNull().default(0),
  /** Of those, leads not seen in an earlier run. */
  leadsAdded: integer("leads_added").notNull().default(0),
  /** Leads dropped: failing the schema, or from an excluded company. */
  droppedLeads: text("dropped_leads", { mode: "json" }).$type<DroppedLead[]>().notNull().default(sql`'[]'`),
  /** How far the agent has got: its plan, the steps done and what it is doing; null for runs from before progress. */
  progress: text("progress", { mode: "json" }).$type<LeadRunProgress>(),
});

/**
 * A job lead found by the leads agent. One row per job: a lead found again in a later run (same posting URL, or same
 * company and role) updates this row instead of adding another.
 */
export const leads = sqliteTable(
  "leads",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    company: text("company").notNull(),
    role: text("role").notNull(),
    postingUrl: text("posting_url").notNull(),
    /** Where the role is, as the posting states it, e.g. "Dubai, UAE" or "Remote, Europe". */
    location: text("location").notNull(),
    workMode: text("work_mode").$type<WorkMode>().notNull(),
    /** The label of the location target the lead was found for, as it read when the run found it. */
    matchedTarget: text("matched_target").notNull(),
    /** The salary as advertised, e.g. "$90k-$120k"; null when unknown. */
    salary: text("salary"),
    /** How well the role fits the CV and preferences, 0-100. */
    fitScore: integer("fit_score").notNull(),
    rationale: text("rationale").notNull(),
    /** Where the lead was found, e.g. "Hacker News: Who is hiring" or "Wellfound". */
    source: text("source").notNull(),
    /** The posting URL normalised for de-duplication (no scheme, "www.", fragment, tracking parameters or trailing slash). */
    urlKey: text("url_key").notNull().unique(),
    /** Company and role normalised for de-duplication. */
    companyRoleKey: text("company_role_key").notNull(),
    firstRunId: integer("first_run_id").references(() => leadRuns.id),
    /** When the user dismissed the lead: it is hidden, and stays hidden when a later run finds it again. */
    dismissedAt: integer("dismissed_at", { mode: "timestamp" }),
    /** The application the lead was turned into; null until it is. */
    applicationId: integer("application_id").references(() => applications.id, { onDelete: "set null" }),
    lastRunId: integer("last_run_id").references(() => leadRuns.id),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (table) => [index("leads_company_role_key_idx").on(table.companyRoleKey), index("leads_fit_score_idx").on(table.fitScore)],
);

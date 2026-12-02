import { desc, isNull } from "drizzle-orm";
import type { Db } from "@/db/client";
import { applications, leads } from "@/db/schema";
import type { ApplicationStatus } from "@/applications/status";
import type { Cv } from "@/cv/schema";
import { getLatestRun, getRun, listRuns, type Run } from "@/runs/store";
import type { AnsweredQuestion, AskQuestion, AskResult } from "@/runs/questions";
import type { RunEventInput } from "@/runs/types";
import { getSearchPreferences, type SearchPreferences } from "./preferences";
import { companyKey } from "./dedupe";
import type { DroppedLead } from "./schema";

/** The run kind id of a lead search, as stored in `runs.kind`. */
export const LEAD_SEARCH_KIND = "lead-search";

/** One run of the leads agent: a stored run of kind lead-search. */
export type LeadsRun = Run;
/** A stored lead. */
export type Lead = typeof leads.$inferSelect;

/** What a finished lead search recorded in its run's `result`. */
export type LeadSearchResult = {
  /** Leads the agent returned that passed validation (new or already known). */
  leadsFound: number;
  /** Of those, leads not seen in an earlier run. */
  leadsAdded: number;
  /** Leads dropped: failing the schema, or from an excluded company. */
  droppedLeads: DroppedLead[];
};

/** A run's lead search result; zero leads for a run that did not finish (or has not yet). */
export function leadSearchResult(run: Pick<Run, "result">): LeadSearchResult {
  const result = (run.result ?? {}) as Partial<LeadSearchResult>;
  return { leadsFound: result.leadsFound ?? 0, leadsAdded: result.leadsAdded ?? 0, droppedLeads: result.droppedLeads ?? [] };
}

/** A lead the user dismissed, which searches should not return again. */
export type DismissedLead = Pick<Lead, "company" | "role" | "postingUrl">;

/**
 * What the leads agent is given: the CV to match leads against, the search preferences, the leads the user dismissed,
 * `signal` (aborted when the run is cancelled or times out) and `onEvent` to record run events as it goes.
 */
export type LeadsAgentInput = {
  /** The user's Claude Code, as the run's dequeue-time check found it. */
  executablePath: string;
  /** The lead search task's model (`getTaskModel`). */
  model: string;
  cv: Cv;
  preferences: SearchPreferences;
  dismissed: DismissedLead[];
  signal?: AbortSignal;
  onEvent: (event: RunEventInput) => void;
  /** The `ask_user` tool's backing: asks the user and resolves with their answers (the run's `ctx.ask`). */
  ask: (questions: AskQuestion[]) => Promise<AskResult>;
  /** Answers the user gave in earlier attempts of this run, which the prompt carries so nothing is asked twice. */
  priorAnswers: readonly AnsweredQuestion[];
};

/**
 * The leads agent: searches for roles and returns its raw output, which should be a list of leads (or `{ leads }`).
 * The output is validated by the lead search run, so the agent may return anything; it throws when the search itself fails.
 */
export type LeadsAgent = (input: LeadsAgentInput) => Promise<unknown>;

export function getLeadsRun(db: Db, id: number): LeadsRun | undefined {
  const run = getRun(db, id);
  return run?.kind === LEAD_SEARCH_KIND ? run : undefined;
}

/** The most recently stored lead search run (queued, running or finished), if any. */
export function getLatestLeadsRun(db: Db): LeadsRun | undefined {
  return getLatestRun(db, LEAD_SEARCH_KIND);
}

/** An application to a lead's company, flagging that the user has applied there before. */
export type CompanyApplication = { id: number; position: string; status: ApplicationStatus; draft: boolean };

/** A lead as listed: with the applications to its company, other than the one made from it, oldest first. */
export type ListedLead = Lead & { companyApplications: CompanyApplication[] };

/** The leads a run found first, best fit first; `run` is null for leads whose run is gone. */
export type LeadGroup = { run: LeadsRun | null; leads: ListedLead[] };

/** Every application, by company (matched as `companyKey` does), oldest first. */
function applicationsByCompany(db: Db): Map<string, CompanyApplication[]> {
  const byCompany = new Map<string, CompanyApplication[]>();
  const rows = db
    .select({
      id: applications.id,
      company: applications.company,
      position: applications.position,
      status: applications.status,
      draft: applications.draft,
    })
    .from(applications)
    .orderBy(applications.id)
    .all();
  for (const { company, ...application } of rows) {
    const key = companyKey(company);
    byCompany.set(key, [...(byCompany.get(key) ?? []), application]);
  }
  return byCompany;
}

/**
 * Every lead grouped by the run that first found it, newest run first. A lead found again later stays in its first
 * run's group (its `lastRunId` says when it was last seen). Runs that found nothing new have no group. Each lead lists
 * the applications already made to its company. With `salaryListedOnly`, leads with no salary are left out (and so
 * are groups left empty).
 */
export function listLeadGroups(db: Db, { salaryListedOnly = false }: { salaryListedOnly?: boolean } = {}): LeadGroup[] {
  const runs = new Map(listRuns(db).map((run) => [run.id, run]));
  const byCompany = applicationsByCompany(db);
  const groups = new Map<number | null, LeadGroup>();
  for (const row of listLeads(db)) {
    if (salaryListedOnly && !row.salary) continue;
    const companyApplications = (byCompany.get(companyKey(row.company)) ?? []).filter((a) => a.id !== row.applicationId);
    const lead = { ...row, companyApplications };
    const runId = lead.firstRunId !== null && runs.has(lead.firstRunId) ? lead.firstRunId : null;
    let group = groups.get(runId);
    if (!group) groups.set(runId, (group = { run: runId === null ? null : runs.get(runId)!, leads: [] }));
    group.leads.push(lead);
  }
  return [...groups.values()].sort((a, b) => (b.run?.id ?? 0) - (a.run?.id ?? 0));
}

/** Every lead, best fit first (then most recently seen), leaving out dismissed leads and companies the preferences exclude. */
export function listLeads(db: Db): Lead[] {
  const excluded = new Set(getSearchPreferences(db).excludedCompanies.map(companyKey));
  return db
    .select()
    .from(leads)
    .where(isNull(leads.dismissedAt))
    .orderBy(desc(leads.fitScore), desc(leads.updatedAt), desc(leads.id))
    .all()
    .filter((lead) => !excluded.has(companyKey(lead.company)));
}

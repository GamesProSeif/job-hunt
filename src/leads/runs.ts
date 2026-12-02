import { and, desc, eq, isNotNull, isNull, lt, or } from "drizzle-orm";
import type { Db } from "@/db/client";
import { applications, leadRuns, leads } from "@/db/schema";
import type { ApplicationStatus } from "@/applications/status";
import type { Cv } from "@/cv/schema";
import { getCvVersion, getNewestCvVersion } from "@/cv/versions";
import { getSearchPreferences, type SearchPreferences } from "./preferences";
import { targetLabel } from "./locations";
import { leadLabel, parseLeads, type DroppedLead, type ParsedLead, type ValidLead } from "./schema";
import { companyKey, companyRoleKey, urlKey } from "./dedupe";
import { applyLeadsEvent, INITIAL_PROGRESS, type LeadsAgentEvent } from "./progress";

/** One run of the leads agent, as recorded. */
export type LeadsRun = typeof leadRuns.$inferSelect;
/** A stored lead. */
export type Lead = typeof leads.$inferSelect;

/** A lead the user dismissed, which searches should not return again. */
export type DismissedLead = Pick<Lead, "company" | "role" | "postingUrl">;

/**
 * What the leads agent is given: the CV to match leads against, the search preferences, the leads the user dismissed,
 * and `onEvent` to report its plan and progress as it goes.
 */
export type LeadsAgentInput = {
  cv: Cv;
  preferences: SearchPreferences;
  dismissed: DismissedLead[];
  onEvent: (event: LeadsAgentEvent) => void;
};

/**
 * The leads agent: searches for roles and returns its raw output, which should be a list of leads (or `{ leads }`).
 * The output is validated here, so the agent may return anything; it throws when the search itself fails.
 */
export type LeadsAgent = (input: LeadsAgentInput) => Promise<unknown>;

/** A run is already going; only one runs at a time. */
export class LeadsRunInProgressError extends Error {
  constructor(readonly run: LeadsRun) {
    super("A leads search is already running.");
    this.name = "LeadsRunInProgressError";
  }
}

/** How long a run may stay "running" before it is taken to have been interrupted (say, by the server stopping). */
const STALE_AFTER_MS = 60 * 60 * 1000;

export function getLeadsRun(db: Db, id: number): LeadsRun | undefined {
  return db.select().from(leadRuns).where(eq(leadRuns.id, id)).get();
}

/** The most recently started run, if any has run. */
export function getLatestLeadsRun(db: Db): LeadsRun | undefined {
  return db.select().from(leadRuns).orderBy(desc(leadRuns.id)).limit(1).get();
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
  const runs = new Map(db.select().from(leadRuns).all().map((run) => [run.id, run]));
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

/**
 * Record that a leads run started. Throws `LeadsRunInProgressError` while another is running; a run left running
 * for over an hour is marked failed as interrupted first.
 */
export function startLeadsRun(db: Db, now = new Date()): LeadsRun {
  return db.transaction((tx) => {
    tx.update(leadRuns)
      .set({ status: "failed", finishedAt: now, error: "The run was interrupted before it finished." })
      .where(and(eq(leadRuns.status, "running"), lt(leadRuns.startedAt, new Date(now.getTime() - STALE_AFTER_MS))))
      .run();
    const running = tx.select().from(leadRuns).where(eq(leadRuns.status, "running")).get();
    if (running) throw new LeadsRunInProgressError(running);
    return tx.insert(leadRuns).values({ status: "running", startedAt: now, progress: INITIAL_PROGRESS }).returning().get();
  });
}

function recordFailure(db: Db, runId: number, error: string, droppedLeads: DroppedLead[] = []): LeadsRun {
  return db
    .update(leadRuns)
    .set({ status: "failed", finishedAt: new Date(), error, droppedLeads })
    .where(eq(leadRuns.id, runId))
    .returning()
    .get();
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const NO_TARGET_REASON = "Matches none of the location targets";

/** A lead that passed screening, with the label of the location target it matched. */
type KeptLead = ValidLead & { matchedTarget: string };

/**
 * Split off leads to drop, reporting each with every reason: one from an excluded company, or whose target index is
 * missing or past the targets. The rest carry the label of their target as it reads now.
 */
function screened(found: ParsedLead[], preferences: SearchPreferences): { kept: KeptLead[]; dropped: DroppedLead[] } {
  const excluded = new Set(preferences.excludedCompanies.map(companyKey));
  const labels = preferences.locationTargets.map(targetLabel);
  const kept: KeptLead[] = [];
  const dropped: DroppedLead[] = [];
  for (const { index, lead } of found) {
    const reasons: string[] = [];
    if (excluded.has(companyKey(lead.company))) reasons.push(`${lead.company} is in the excluded companies.`);
    const matchedTarget = lead.targetIndex === null ? undefined : labels[lead.targetIndex];
    if (matchedTarget === undefined) reasons.push(NO_TARGET_REASON);
    if (reasons.length > 0 || matchedTarget === undefined) dropped.push({ index, label: leadLabel(lead.company, lead.role)!, reasons });
    else kept.push({ ...lead, matchedTarget });
  }
  return { kept, dropped };
}

/** The lead's columns: all but the agent's `targetIndex`, which only means something against the targets of the run that found it. */
function leadColumns(lead: KeptLead) {
  const { company, role, postingUrl, location, workMode, matchedTarget, salary, fitScore, rationale, source } = lead;
  return { company, role, postingUrl, location, workMode, matchedTarget, salary, fitScore, rationale, source };
}

/**
 * Store the run's leads: a lead already known (by posting URL, or company and role) is updated, not added again.
 * Returns how many distinct leads the run found, and how many of them are new.
 */
function storeLeads(db: Db, runId: number, found: KeptLead[]): { found: number; added: number } {
  const leadIds = new Set<number>();
  let added = 0;
  const now = new Date();
  for (const lead of found) {
    const keys = { urlKey: urlKey(lead.postingUrl), companyRoleKey: companyRoleKey(lead.company, lead.role) };
    const existing = db
      .select()
      .from(leads)
      .where(or(eq(leads.urlKey, keys.urlKey), eq(leads.companyRoleKey, keys.companyRoleKey)))
      .orderBy(desc(eq(leads.urlKey, keys.urlKey)))
      .limit(1)
      .get();
    if (existing) {
      // The first posting URL and names are kept: the lead is the same job, whichever page the agent found it on. A
      // dismissed lead stays dismissed.
      db.update(leads)
        .set({
          location: lead.location,
          workMode: lead.workMode,
          matchedTarget: lead.matchedTarget,
          salary: lead.salary ?? existing.salary,
          fitScore: lead.fitScore,
          rationale: lead.rationale,
          source: lead.source,
          lastRunId: runId,
          updatedAt: now,
        })
        .where(eq(leads.id, existing.id))
        .run();
      leadIds.add(existing.id);
    } else {
      const row = db
        .insert(leads)
        .values({ ...leadColumns(lead), ...keys, firstRunId: runId, lastRunId: runId, createdAt: now, updatedAt: now })
        .returning({ id: leads.id })
        .get();
      leadIds.add(row.id);
      added++;
    }
  }
  return { found: leadIds.size, added };
}

/** Leads the user dismissed, oldest first. */
function listDismissedLeads(db: Db): DismissedLead[] {
  return db
    .select({ company: leads.company, role: leads.role, postingUrl: leads.postingUrl })
    .from(leads)
    .where(isNotNull(leads.dismissedAt))
    .orderBy(leads.dismissedAt, leads.id)
    .all();
}

/** Records the agent's events on the run as they come, so the leads page can show its progress. */
function progressRecorder(db: Db, runId: number): (event: LeadsAgentEvent) => void {
  let progress = getLeadsRun(db, runId)?.progress ?? INITIAL_PROGRESS;
  return (event) => {
    const next = applyLeadsEvent(progress, event);
    if (next === progress) return;
    progress = next;
    try {
      db.update(leadRuns).set({ progress }).where(and(eq(leadRuns.id, runId), eq(leadRuns.status, "running"))).run();
    } catch (error) {
      // Progress is only for display: a failed write must not stop the search.
      console.error(`Could not record the progress of leads run ${runId}:`, error);
    }
  };
}

async function runAgentAndStore(db: Db, runId: number, agent: LeadsAgent): Promise<LeadsRun> {
  const preferences = getSearchPreferences(db);
  if (preferences.targetRoles.length === 0) return recordFailure(db, runId, "Add at least one target role to the search preferences first.");
  const version = preferences.baseCvVersionId !== null ? getCvVersion(db, preferences.baseCvVersionId) : getNewestCvVersion(db);
  if (!version) return recordFailure(db, runId, "There is no CV version to match leads against.");

  const onEvent = progressRecorder(db, runId);
  let output: unknown;
  try {
    output = await agent({ cv: version.cv, preferences, dismissed: listDismissedLeads(db), onEvent });
  } catch (error) {
    return recordFailure(db, runId, errorMessage(error));
  }
  onEvent({ type: "finishing" });

  const parsed = parseLeads(output);
  if (!parsed.usable) return recordFailure(db, runId, parsed.error);
  const { kept, dropped: screenedOut } = screened(parsed.leads, preferences);
  const droppedLeads = [...parsed.dropped, ...screenedOut].sort((a, b) => a.index - b.index);

  try {
    return db.transaction((tx) => {
      const counts = storeLeads(tx, runId, kept);
      return tx
        .update(leadRuns)
        .set({ status: "succeeded", finishedAt: new Date(), leadsFound: counts.found, leadsAdded: counts.added, droppedLeads })
        .where(eq(leadRuns.id, runId))
        .returning()
        .get();
    });
  } catch (error) {
    return recordFailure(db, runId, `Could not store the leads: ${errorMessage(error)}`, droppedLeads);
  }
}

/**
 * Finish the started run `runId`: run the agent and record the outcome. Valid leads are stored (de-duplicated against
 * earlier runs), invalid and excluded ones are dropped and reported, and any failure is recorded as the run's error.
 * Returns the finished run; throws only if even the failure cannot be recorded.
 */
export async function finishLeadsRun(db: Db, runId: number, agent: LeadsAgent): Promise<LeadsRun> {
  try {
    return await runAgentAndStore(db, runId, agent);
  } catch (error) {
    return recordFailure(db, runId, `The leads search failed: ${errorMessage(error)}`);
  }
}

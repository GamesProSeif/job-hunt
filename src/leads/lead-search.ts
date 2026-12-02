import { desc, eq, isNotNull, or } from "drizzle-orm";
import { getTaskModel } from "@/agent/task-models";
import type { Db } from "@/db/client";
import { leads } from "@/db/schema";
import { getCvVersion, getNewestCvVersion } from "@/cv/versions";
import { defineRunKind, RunFailure, type RunKind } from "@/runs/registry";
import { FINISHING_STATE } from "./progress";
import { getSearchPreferences, type SearchPreferences } from "./preferences";
import { targetLabel } from "./locations";
import { leadLabel, parseLeads, type DroppedLead, type ParsedLead, type ValidLead } from "./schema";
import { companyKey, companyRoleKey, urlKey } from "./dedupe";
import { LEAD_SEARCH_KIND, type DismissedLead, type LeadSearchResult, type LeadsAgent } from "./runs";

/** A lead search takes no input: it reads the preferences, CV and dismissed leads when it starts running. */
const LEAD_SEARCH_TIMEOUT_MS = 20 * 60 * 1000;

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

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The lead search run kind, searching with `agent`. Valid leads are stored (de-duplicated against earlier runs), invalid
 * and excluded ones are dropped and reported in the run's result, and any failure fails the run with its message.
 */
export function createLeadSearchKind(agent: LeadsAgent): RunKind {
  return defineRunKind({
    id: LEAD_SEARCH_KIND,
    label: "Lead search",
    pluralLabel: "lead searches",
    timeoutMs: LEAD_SEARCH_TIMEOUT_MS,
    usesClaudeCode: true,
    async execute({ db, runId, signal, emit, claudeCode, ask, priorAnswers }) {
      if (!claudeCode) throw new Error("Claude Code was not checked before the lead search started.");
      const preferences = getSearchPreferences(db);
      if (preferences.targetRoles.length === 0) throw new Error("Add at least one target role to the search preferences first.");
      const version = preferences.baseCvVersionId !== null ? getCvVersion(db, preferences.baseCvVersionId) : getNewestCvVersion(db);
      if (!version) throw new Error("There is no CV version to match leads against.");

      const output = await agent({ executablePath: claudeCode.path, model: getTaskModel(db, "lead-search"), cv: version.cv, preferences, dismissed: listDismissedLeads(db), signal, onEvent: emit, ask, priorAnswers });
      if (signal.aborted) throw new Error("The leads search was stopped.");
      emit({ type: "status", state: FINISHING_STATE });

      const parsed = parseLeads(output);
      if (!parsed.usable) throw new RunFailure(parsed.error, { leadsFound: 0, leadsAdded: 0, droppedLeads: [] } satisfies LeadSearchResult);
      const { kept, dropped: screenedOut } = screened(parsed.leads, preferences);
      const droppedLeads = [...parsed.dropped, ...screenedOut].sort((a, b) => a.index - b.index);

      try {
        const counts = db.transaction((tx) => storeLeads(tx, runId, kept));
        return { leadsFound: counts.found, leadsAdded: counts.added, droppedLeads } satisfies LeadSearchResult;
      } catch (error) {
        throw new RunFailure(`Could not store the leads: ${errorMessage(error)}`, { leadsFound: 0, leadsAdded: 0, droppedLeads } satisfies LeadSearchResult);
      }
    },
  });
}

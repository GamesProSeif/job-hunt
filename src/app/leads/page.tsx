import { Suspense } from "react";
import { connection } from "next/server";
import { getDb } from "@/db/client";
import { getNewestCvVersion, listCvVersions } from "@/cv/versions";
import { NoCvYet } from "@/components/no-cv-yet";
import { getSearchPreferences } from "@/leads/preferences";
import { getLatestLeadsRun, listLeadGroups, type LeadGroup, type LeadsRun } from "@/leads/runs";
import { LeadGroups, type LeadGroupView } from "@/components/lead-groups";
import { LeadsRunPanel, type LeadsRunSummary } from "@/components/leads-run-panel";
import { SalaryFilter } from "@/components/salary-filter";
import { SearchPreferencesForm } from "@/components/search-preferences-form";
import { toFormValues } from "./preferences-form";
import { ChevronRightIcon } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

function toSummary(run: LeadsRun | undefined): LeadsRunSummary | null {
  if (!run) return null;
  return { ...run, startedAt: run.startedAt.toISOString(), finishedAt: run.finishedAt?.toISOString() ?? null };
}

async function LeadsSearch() {
  await connection();
  const db = getDb();
  if (!getNewestCvVersion(db)) return <NoCvYet>A search matches leads against your CV, and there is none yet.</NoCvYet>;
  return <LeadsRunPanel run={toSummary(getLatestLeadsRun(db))} />;
}

function toGroupView({ run, leads }: LeadGroup): LeadGroupView {
  return {
    run: run && { id: run.id, startedAt: run.startedAt.toISOString(), leadsFound: run.leadsFound, leadsAdded: run.leadsAdded },
    leads: leads.map((lead) => ({
      id: lead.id,
      company: lead.company,
      role: lead.role,
      postingUrl: lead.postingUrl,
      location: lead.location,
      workMode: lead.workMode,
      matchedTarget: lead.matchedTarget,
      salary: lead.salary,
      fitScore: lead.fitScore,
      rationale: lead.rationale,
      source: lead.source,
      seenAgain: lead.lastRunId !== null && lead.lastRunId !== lead.firstRunId,
      applicationId: lead.applicationId,
      companyApplications: lead.companyApplications,
    })),
  };
}

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;

async function Leads({ searchParams }: { searchParams: SearchParams }) {
  const { salary } = await searchParams;
  await connection();
  const listedOnly = salary === "listed";
  const db = getDb();
  const groups = listLeadGroups(db, { salaryListedOnly: listedOnly });
  // Without the filter, nothing listed means no leads at all; with it, the switch has to stay to turn it off.
  if (groups.length === 0 && !listedOnly) return <p className="text-muted-foreground">No leads yet. Run a search to find some.</p>;
  return (
    <div className="space-y-3">
      <SalaryFilter listedOnly={listedOnly} />
      {groups.length === 0 ? (
        <p className="text-muted-foreground">No leads with a salary listed.</p>
      ) : (
        <LeadGroups groups={groups.map(toGroupView)} />
      )}
    </div>
  );
}

async function Preferences() {
  await connection();
  const db = getDb();
  return <SearchPreferencesForm initial={toFormValues(getSearchPreferences(db))} cvVersions={listCvVersions(db).map(({ id, name }) => ({ id, name }))} />;
}

export default function LeadsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main className="space-y-4">
      <h1 className="text-2xl font-semibold">Leads</h1>
      <Card>
        <CardHeader>
          <CardTitle>Search</CardTitle>
          <CardDescription>
            A Claude agent searches the web for roles in your location targets that match your base CV and search preferences. Leads it has found
            before are updated, not added again.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Suspense fallback={null}>
            <LeadsSearch />
          </Suspense>
        </CardContent>
      </Card>
      {/* Above the leads, so the search can be tuned without scrolling past them; folded away once set. */}
      <Collapsible className="rounded-xl bg-card">
        <CollapsibleTrigger className="group flex w-full items-center gap-2 rounded-xl px-4 py-3 text-left hover:bg-muted/50 focus-visible:outline-2">
          <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[panel-open]:rotate-90" />
          <span className="font-medium">Search preferences</span>
          <span className="text-sm text-muted-foreground">Target roles, location targets, excluded companies, base CV</span>
        </CollapsibleTrigger>
        <CollapsibleContent className="border-t px-4 py-4">
          <Suspense fallback={null}>
            <Preferences />
          </Suspense>
        </CollapsibleContent>
      </Collapsible>
      <Suspense fallback={null}>
        <Leads searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

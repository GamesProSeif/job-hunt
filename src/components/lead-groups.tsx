"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { ChevronRightIcon, ExternalLinkIcon, FilePlusIcon, XIcon } from "lucide-react";
import { convertLeadAction, dismissLeadAction, type LeadActionResult } from "@/app/leads/actions";
import { STATUS_LABELS } from "@/applications/status";
import type { CompanyApplication } from "@/leads/runs";
import { WORK_MODE_LABELS, type WorkMode } from "@/leads/schema";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

/** A lead as the table shows it. */
export type LeadRow = {
  id: number;
  company: string;
  role: string;
  postingUrl: string;
  /** Where the role is, as the posting states it. */
  location: string;
  workMode: WorkMode;
  /** The label of the location target the lead was found for. */
  matchedTarget: string;
  salary: string | null;
  fitScore: number;
  rationale: string;
  source: string;
  /** Found again by a later search than the one it is grouped under. */
  seenAgain: boolean;
  /** The application made from this lead; null until it is converted. */
  applicationId: number | null;
  /** Other applications to the lead's company: the user has applied there before. */
  companyApplications: CompanyApplication[];
};

/** The leads one search found first; `run` is null for leads whose search is no longer recorded. */
export type LeadGroupView = {
  run: { id: number; startedAt: string; leadsFound: number; leadsAdded: number } | null;
  leads: LeadRow[];
};

/** The fit score out of 100, as a figure; a strong fit (75 and over) takes the one hue. */
function FitScore({ score }: { score: number }) {
  return <span className={score >= 75 ? "num text-base font-medium text-hue" : "num text-base"}>{score}</span>;
}

function groupTitle(run: LeadGroupView["run"]): string {
  if (!run) return "Earlier searches";
  return `Search on ${new Date(run.startedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`;
}

function groupSummary({ run, leads }: LeadGroupView): string {
  const count = `${leads.length} ${leads.length === 1 ? "lead" : "leads"}`;
  if (!run) return count;
  const seenBefore = run.leadsFound - run.leadsAdded;
  return seenBefore > 0 ? `${count} · ${seenBefore} more already found by an earlier search` : count;
}

/** Flags a lead whose company the user has applied to already, linking those applications. */
function AppliedBefore({ applications }: { applications: LeadRow["companyApplications"] }) {
  if (applications.length === 0) return null;
  // Drafts were never sent: only a submitted application means the user applied there.
  const applied = applications.some((application) => !application.draft);
  return (
    <div className="mt-1 space-y-0.5">
      <Badge variant={applied ? "secondary" : "outline"}>{applied ? "Applied before" : "Drafted before"}</Badge>
      {applications.map((application) => (
        <Link key={application.id} href={`/applications/${application.id}`} className="block text-xs text-muted-foreground hover:underline">
          {application.position} ({application.draft ? "Draft" : STATUS_LABELS[application.status]})
        </Link>
      ))}
    </div>
  );
}

/** Turns a lead into a draft application, or dismisses it; once converted, links its application. */
export function LeadActions({ lead, compact = false }: { lead: Pick<LeadRow, "id" | "role" | "company" | "applicationId">; compact?: boolean }) {
  const [pending, startTransition] = useTransition();
  const [action, setAction] = useState<"convert" | "dismiss" | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (lead.applicationId !== null) {
    return (
      <Link href={`/applications/${lead.applicationId}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
        Open application
      </Link>
    );
  }

  function run(kind: "convert" | "dismiss", act: () => Promise<LeadActionResult>) {
    setAction(kind);
    setError(null);
    startTransition(async () => {
      const result = await act();
      if (result.status === "error") setError(result.message);
    });
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex gap-1">
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() => run("convert", () => convertLeadAction(lead.id))}
          title="Make a draft application, with the job description read from the posting"
          aria-label={compact ? `Draft an application to ${lead.company}` : undefined}
        >
          <FilePlusIcon data-icon="inline-start" />
          {pending && action === "convert" ? "Drafting…" : compact ? "Draft" : "Draft application"}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() => run("dismiss", () => dismissLeadAction(lead.id))}
          aria-label={`Dismiss ${lead.role} at ${lead.company}`}
          title="Dismiss: hide it here and from later searches"
        >
          <XIcon />
        </Button>
      </div>
      {error && <p className="max-w-48 text-right text-xs text-destructive">{error}</p>}
    </div>
  );
}

/** The lead's facts on one line: `location · work mode · salary · source`. */
function detailLine(lead: LeadRow): string {
  return [lead.location, WORK_MODE_LABELS[lead.workMode], lead.salary ?? "Salary not given", lead.source].join(" · ");
}

/**
 * Three columns, so the actions sit next to the lead and the table never scrolls sideways: the fit score, the lead
 * itself (role, company, rationale, its details on one wrapping line, and the target it matched), then the actions.
 */
function LeadsTable({ leads }: { leads: LeadRow[] }) {
  return (
    <Table className="table-fixed">
      <colgroup>
        <col className="w-14" />
        <col />
        <col className="w-52 max-sm:w-0" />
      </colgroup>
      <TableHeader>
        <TableRow>
          <TableHead className="pl-4 text-right">Fit</TableHead>
          <TableHead>Lead</TableHead>
          <TableHead className="pr-4 text-right max-sm:hidden">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {leads.map((lead) => (
          <TableRow key={lead.id} className="align-top">
            <TableCell className="pl-4 text-right"><FitScore score={lead.fitScore} /></TableCell>
            <TableCell className="whitespace-normal">
              <a href={lead.postingUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium hover:underline">
                {lead.role}
                <ExternalLinkIcon className="size-3.5 shrink-0" aria-label="(opens the posting)" />
              </a>
              <p>{lead.company}</p>
              <AppliedBefore applications={lead.companyApplications} />
              <p className="mt-1 text-sm text-muted-foreground">{lead.rationale}</p>
              <p className="mt-1 text-[13px] break-words text-muted-foreground">{detailLine(lead)}</p>
              <p className="mt-0.5 text-[13px] break-words text-muted-foreground">Matched: {lead.matchedTarget}</p>
              {lead.seenAgain && <p className="mt-1 text-xs text-muted-foreground">Found again by a later search.</p>}
              {/* Below 640px the actions join the lead. */}
              <div className="mt-2 flex sm:hidden">
                <LeadActions lead={lead} />
              </div>
            </TableCell>
            <TableCell className="pr-4 text-right max-sm:hidden">
              <LeadActions lead={lead} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

const groupKey = (group: LeadGroupView) => (group.run ? String(group.run.id) : "earlier");

/**
 * Leads grouped by the search that found them, newest first. Each group collapses on its own; the newest starts open,
 * and so does a new search's group when it arrives.
 */
export function LeadGroups({ groups }: { groups: LeadGroupView[] }) {
  const newest = groups[0] ? groupKey(groups[0]) : null;
  const [open, setOpen] = useState<Set<string>>(() => new Set(newest ? [newest] : []));
  const [seenNewest, setSeenNewest] = useState(newest);
  if (newest !== seenNewest) {
    setSeenNewest(newest);
    if (newest) setOpen((current) => new Set(current).add(newest));
  }

  function toggle(key: string, isOpen: boolean) {
    setOpen((current) => {
      const next = new Set(current);
      if (isOpen) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  return (
    <div className="space-y-3">
      {groups.map((group) => (
        <Collapsible
          key={groupKey(group)}
          open={open.has(groupKey(group))}
          onOpenChange={(isOpen) => toggle(groupKey(group), isOpen)}
          className="rounded-xl bg-card"
        >
          <CollapsibleTrigger className="group flex w-full items-center gap-2 rounded-xl px-4 py-3 text-left hover:bg-muted/50 focus-visible:outline-2">
            <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[panel-open]:rotate-90" />
            <span className="font-medium">{groupTitle(group.run)}</span>
            <span className="text-sm text-muted-foreground">{groupSummary(group)}</span>
          </CollapsibleTrigger>
          <CollapsibleContent className="border-t">
            <LeadsTable leads={group.leads} />
          </CollapsibleContent>
        </Collapsible>
      ))}
    </div>
  );
}

import { LoadingBlock } from "@/components/loading-block";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { ArrowDownIcon, ArrowUpIcon, PlusIcon } from "lucide-react";
import { getDb } from "@/db/client";
import {
  DEFAULT_APPLICATION_SORT,
  defaultSortOrder,
  listApplicationChannels,
  listApplications,
  parseApplicationQuery,
  todayIsoDate,
  type ApplicationQuery,
  type ApplicationSort,
} from "@/applications/applications";
import { followUpState, listDueFollowUps } from "@/applications/pipeline";
import { APPLICATION_STATUSES, STATUS_LABELS } from "@/applications/status";
import { ApplicationBadge } from "@/components/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

function listHref({ draft, archived, ...query }: ApplicationQuery): string {
  // Drafts are filtered as a status in the URL, as the status filter offers them.
  const params = new URLSearchParams(Object.entries(query).filter((entry): entry is [string, string] => Boolean(entry[1])));
  if (draft) params.set("status", "draft");
  if (archived) params.set("archived", "1");
  const search = params.toString();
  return search ? `/applications?${search}` : "/applications";
}

/** A column heading that sorts by its column; a second click reverses the order. */
function SortHeading({ query, sort, label }: { query: ApplicationQuery; sort: ApplicationSort; label: string }) {
  const current = (query.sort ?? DEFAULT_APPLICATION_SORT) === sort;
  const order = query.order ?? defaultSortOrder(sort);
  const next = current ? (order === "asc" ? "desc" : "asc") : defaultSortOrder(sort);
  const Arrow = order === "asc" ? ArrowUpIcon : ArrowDownIcon;
  return (
    <Link
      href={listHref({ ...query, sort, order: next })}
      className="inline-flex items-center gap-1 hover:text-foreground"
      aria-label={`Sort by ${label.toLowerCase()}`}
    >
      {label}
      {current && <Arrow className="size-3.5" aria-hidden="true" />}
    </Link>
  );
}

function Filters({ query, channels }: { query: ApplicationQuery; channels: string[] }) {
  return (
    <Form action="/applications" className="flex flex-wrap items-end gap-3">
      {query.sort && <input type="hidden" name="sort" value={query.sort} />}
      {query.order && <input type="hidden" name="order" value={query.order} />}
      {query.archived && <input type="hidden" name="archived" value="1" />}
      <div className="grid gap-1.5">
        <Label htmlFor="filter-company">Company</Label>
        <Input id="filter-company" name="company" defaultValue={query.company} placeholder="Any" className="w-48" />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="filter-channel">Channel</Label>
        <NativeSelect id="filter-channel" name="channel" defaultValue={query.channel ?? ""} className="w-48">
          <NativeSelectOption value="">All channels</NativeSelectOption>
          {channels.map((channel) => (
            <NativeSelectOption key={channel} value={channel}>
              {channel}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="filter-status">Status</Label>
        <NativeSelect id="filter-status" name="status" defaultValue={query.draft ? "draft" : (query.status ?? "")} className="w-40">
          <NativeSelectOption value="">All statuses</NativeSelectOption>
          <NativeSelectOption value="draft">Draft</NativeSelectOption>
          {APPLICATION_STATUSES.map((status) => (
            <NativeSelectOption key={status} value={status}>
              {STATUS_LABELS[status]}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="filter-from">Applied from</Label>
        <Input id="filter-from" name="from" type="date" defaultValue={query.from} className="w-40" />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="filter-to">to</Label>
        <Input id="filter-to" name="to" type="date" defaultValue={query.to} className="w-40" />
      </div>
      <Button type="submit" variant="secondary">Filter</Button>
      <Link href={listHref({ archived: query.archived })} className={buttonVariants({ variant: "ghost" })}>Clear</Link>
      <Link href={listHref({ archived: !query.archived })} className={buttonVariants({ variant: "link" })}>
        {query.archived ? "Back to active applications" : "View archived"}
      </Link>
    </Form>
  );
}

async function ApplicationsTable({ searchParams }: Pick<PageProps<"/applications">, "searchParams">) {
  await connection();
  const query = parseApplicationQuery(await searchParams);
  const db = getDb();
  const applications = listApplications(db, query);
  const filtered = Boolean(query.company || query.channel || query.status || query.draft || query.from || query.to);
  const today = todayIsoDate();

  return (
    <div className="space-y-4">
      {/* Keyed by the query so the inputs show the URL's filters after a back/forward navigation. */}
      <Filters key={listHref(query)} query={query} channels={listApplicationChannels(db)} />
      {query.archived && <p className="text-sm text-muted-foreground">Showing archived applications. They still count in the stats.</p>}
      {applications.length === 0 ? (
        <p className="text-muted-foreground">
          {filtered
            ? "No applications match these filters."
            : query.archived
              ? "No archived applications. Archive one from its page to clear it out of this list."
              : "No applications yet. Record the first one."}
        </p>
      ) : (
        <div className="rounded-xl bg-card px-2">
          {/* Below 1024px the secondary columns move into a grey second line under the company; nothing is dropped. */}
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-3"><SortHeading query={query} sort="company" label="Company" /></TableHead>
                <TableHead className="max-md:hidden"><SortHeading query={query} sort="position" label="Position" /></TableHead>
                <TableHead className="max-lg:hidden"><SortHeading query={query} sort="channel" label="Channel" /></TableHead>
                <TableHead className="text-right max-sm:hidden"><SortHeading query={query} sort="appliedOn" label="Applied" /></TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right max-lg:hidden">Follow up</TableHead>
                <TableHead className="pr-3 max-lg:hidden">CV version</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {applications.map((application) => {
                const followUpDue = followUpState(application, today);
                const subline = [
                  <span key="position" className="md:hidden">{application.position}</span>,
                  <span key="channel" className="lg:hidden">{application.channel}</span>,
                  <span key="applied" className="sm:hidden">{application.draft ? "Not sent" : application.appliedOn}</span>,
                  application.followUpOn && (
                    <span key="follow" className={followUpDue ? "text-destructive lg:hidden" : "lg:hidden"}>Follow up {application.followUpOn}</span>
                  ),
                  application.cvVersion && <span key="cv" className="lg:hidden">{application.cvVersion.name}</span>,
                ].filter(Boolean);
                return (
                  <TableRow key={application.id}>
                    <TableCell className="pl-3 font-medium whitespace-normal">
                      <Link href={`/applications/${application.id}`} className="underline-offset-4 hover:underline">{application.company}</Link>
                      <p className="flex flex-wrap gap-x-2 text-[13px] font-normal text-muted-foreground lg:hidden [&>span:not(:last-child)]:after:ml-2 [&>span:not(:last-child)]:after:content-['·']">
                        {subline}
                      </p>
                    </TableCell>
                    <TableCell className="whitespace-normal max-md:hidden">{application.position}</TableCell>
                    <TableCell className="max-lg:hidden">{application.channel}</TableCell>
                    <TableCell className="num text-right max-sm:hidden">
                      {application.draft ? <span className="text-muted-foreground">-</span> : application.appliedOn}
                    </TableCell>
                    <TableCell><ApplicationBadge status={application.status} draft={application.draft} /></TableCell>
                    <TableCell className={cn("num text-right max-lg:hidden", followUpDue && "text-destructive")}>
                      {application.followUpOn ?? <span className="text-muted-foreground">-</span>}
                    </TableCell>
                    <TableCell className="pr-3 max-lg:hidden">
                      {application.cvVersion ? (
                        <Link href={`/cv/${application.cvVersion.id}`} className="underline-offset-4 hover:underline">{application.cvVersion.name}</Link>
                      ) : (
                        <span className="text-muted-foreground">-</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

/** Applications to follow up on today or earlier; nothing when none is due. */
async function DueFollowUps() {
  await connection();
  const today = todayIsoDate();
  const due = listDueFollowUps(getDb(), today);
  if (due.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Due for follow-up</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {due.map((application) => (
            <li key={application.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 first:pt-0 last:pb-0">
              <span className={application.overdue ? "w-28 text-sm font-medium text-destructive" : "w-28 text-sm font-medium"}>
                {application.overdue ? application.followUpOn : "Today"}
              </span>
              <Link href={`/applications/${application.id}`} className="font-medium hover:underline">
                {application.company}
              </Link>
              <span className="text-muted-foreground">{application.position}</span>
              <ApplicationBadge status={application.status} draft={application.draft} />
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

export default function ApplicationsPage({ searchParams }: PageProps<"/applications">) {
  return (
    <main className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Applications</h1>
        <Link href="/applications/new" className={buttonVariants()}>
          <PlusIcon data-icon="inline-start" />
          Record application
        </Link>
      </div>
      <Suspense fallback={null}>
        <DueFollowUps />
      </Suspense>
      <Suspense fallback={<LoadingBlock />}>
        <ApplicationsTable searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

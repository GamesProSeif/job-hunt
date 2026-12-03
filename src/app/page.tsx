import Link from "next/link";
import { Suspense, cache } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { isSetupFinished } from "@/setup/setup-state";
import { ArrowUpRightIcon, PlusIcon } from "lucide-react";
import { getDb } from "@/db/client";
import { todayIsoDate } from "@/applications/applications";
import { getTodaySummary, type TodaySummary } from "@/stats/today";
import { getNewestCvVersion } from "@/cv/versions";
import { NoCvYet } from "@/components/no-cv-yet";
import { BlockBoundary } from "@/components/block-error";
import { LeadActions } from "@/components/lead-groups";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/*
 * Today: the screen opened each morning. Its one question: how many applications went out today?
 * The greeting answers it in words; the "Sent today" figure is the largest number on the screen.
 * Grid: a centred 1100px column, 12 columns of 77px with 16px gutters (12 x 77 + 11 x 16 = 1100).
 * Rows: 3/3/3/3 tiles, then 9 + 3 (next leads, this week), then 6 + 6 (drafts, follow-ups).
 */

/** One summary per request, shared by every block. */
const loadSummary = cache(async (): Promise<TodaySummary> => {
  await connection();
  return getTodaySummary(getDb(), { today: todayIsoDate(), limit: 4 });
});

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEKDAYS_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function parts(isoDate: string) {
  const date = new Date(`${isoDate}T00:00:00Z`);
  return { weekday: date.getUTCDay(), day: date.getUTCDate(), month: date.getUTCMonth() };
}

/** "Tuesday 1 December". */
function longDate(isoDate: string) {
  const { weekday, day, month } = parts(isoDate);
  return `${WEEKDAYS_LONG[weekday]} ${day} ${MONTHS[month]}`;
}

/** "1 Dec". */
function shortDate(isoDate: string) {
  const { day, month } = parts(isoDate);
  return `${day} ${MONTHS[month].slice(0, 3)}`;
}

function greeting(hour: number) {
  return hour < 12 ? "Morning" : hour < 18 ? "Afternoon" : "Evening";
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Panel({ title, count, href, linkLabel = "View all", className, children }: {
  title: string;
  count?: number;
  href?: string;
  linkLabel?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={cn("flex flex-col gap-4 rounded-[22px] bg-card p-5", className)}>
      <header className="flex items-center gap-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        {count !== undefined && <span className="pill num">{count}</span>}
        {href && (
          <Link href={href} className="-my-2 ml-auto inline-flex h-9 items-center rounded-full px-1 text-sm text-muted-foreground hover:text-foreground">
            {linkLabel}
          </Link>
        )}
      </header>
      {children}
    </section>
  );
}

/** A sentence in a dashed frame, where a list has nothing in it. */
function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-[14px] border border-dashed border-input px-4 py-3 text-sm text-muted-foreground">{children}</p>;
}

/** A row in a panel: one step lighter than the panel, with a border one step darker. */
const rowCard = "flex min-h-[63px] flex-wrap items-center gap-x-4 gap-y-2 rounded-[14px] border border-border bg-raised px-4 py-2.5";

/** Before there is a CV, the first thing to do is set one up. */
async function SetupPrompt() {
  await connection();
  if (getNewestCvVersion(getDb())) return null;
  return <NoCvYet className="col-span-12" />;
}

/** The greeting carries the screen's answer: how many applications went out today. */
async function GreetingAnswer() {
  const { sentToday } = await loadSummary();
  const answer = sentToday === 0 ? "Nothing sent yet today." : `${plural(sentToday, "application")} out today.`;
  return `${greeting(new Date().getHours())}. ${answer}`;
}

async function GreetingLine() {
  const { today, leftThisWeek, weeklyTarget } = await loadSummary();
  const week = leftThisWeek > 0 ? `${leftThisWeek} more to reach this week's ${weeklyTarget}` : `This week's ${weeklyTarget} reached`;
  return `${longDate(today)} · ${week}`;
}

/** The h1 stays in place while the count loads; only its figures wait. */
function Greeting() {
  return (
    <div className="grid gap-2">
      <h1 className="font-serif text-[28px] leading-[1.1] tracking-[-0.01em] md:text-[44px]">
        <Suspense fallback={<span className="skeleton h-[0.9em] w-[14ch]" aria-label="Loading today's count" />}>
          <GreetingAnswer />
        </Suspense>
      </h1>
      <p className="text-[15px] text-muted-foreground">
        <Suspense fallback={<span className="skeleton h-4 w-72" />}>
          <GreetingLine />
        </Suspense>
      </p>
    </div>
  );
}

function Tile({ label, caption, lead, children }: { label: string; caption: string; lead?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex min-h-32 flex-col rounded-[22px] bg-card p-4">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className={cn("num mt-auto leading-none font-normal", lead ? "text-[36px]" : "text-[26px]")}>{children}</span>
      <span className="mt-2 text-xs text-muted-foreground">{caption}</span>
    </div>
  );
}

const tilesGrid = "col-span-12 grid grid-cols-2 gap-4 lg:grid-cols-4";

async function Tiles() {
  const s = await loadSummary();
  const { weekday, day, month } = parts(s.today);
  return (
    <div className={tilesGrid}>
      <Tile label="Sent today" caption={`${WEEKDAYS[weekday]} ${day} ${MONTHS[month].slice(0, 3)}`} lead>
        {s.sentToday}
      </Tile>
      <Tile label="This week" caption={s.leftThisWeek > 0 ? `${s.leftThisWeek} to go` : "Target reached"}>
        {s.sentThisWeek}
        <span className="text-base text-muted-foreground"> / {s.weeklyTarget}</span>
      </Tile>
      <Tile label="Awaiting reply" caption="No answer yet">{s.awaitingReply}</Tile>
      <Tile label="In process" caption="Screening onwards">{s.inProcess}</Tile>
    </div>
  );
}

function TilesSkeleton() {
  return (
    <div className={tilesGrid} aria-busy="true" aria-label="Loading counts">
      {["Sent today", "This week", "Awaiting reply", "In process"].map((label, i) => (
        <div key={label} className="flex min-h-32 flex-col rounded-[22px] bg-card p-4">
          <span className="text-sm text-muted-foreground">{label}</span>
          <span className={cn("skeleton mt-auto w-12", i === 0 ? "h-9" : "h-[26px]")} />
          <span className="skeleton mt-2 h-3 w-24" />
        </div>
      ))}
    </div>
  );
}

async function NextLeads() {
  const s = await loadSummary();
  return (
    <Panel title="Next leads" count={s.openLeadCount} href="/leads" className="h-full">
      {s.nextLeads.length === 0 ? (
        <Empty>
          No leads waiting.{" "}
          <Link href="/leads" className="text-foreground underline underline-offset-4">Run a search</Link> to find more.
        </Empty>
      ) : (
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-2">
          {s.nextLeads.map((lead) => (
            <li key={lead.id} className={rowCard}>
              <span className="num w-8 text-right text-lg" title="Fit score out of 100">{lead.fitScore}</span>
              <div className="min-w-0 flex-1 basis-48">
                <a href={lead.postingUrl} target="_blank" rel="noreferrer" className="font-medium underline-offset-4 hover:underline">
                  {lead.role}
                  <ArrowUpRightIcon className="ml-1 inline size-3.5 align-[-2px] text-muted-foreground" aria-label="(opens the posting)" />
                </a>
                <p className="text-[13px] text-muted-foreground">
                  {lead.company} · {lead.location}
                  {lead.salary ? ` · ${lead.salary}` : ""}
                </p>
              </div>
              <LeadActions lead={lead} compact />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/** Applications a weekday that keep the week on target: the target spread over Monday to Friday. */
const dailyPace = (weeklyTarget: number) => Math.ceil(weeklyTarget / 5);

/**
 * This week, Monday to Sunday: a bar per day against the daily pace, today's bar in the one hue. The plot takes the
 * panel's height, so the panel stands level with the leads beside it without a blank band.
 */
async function ThisWeek() {
  const s = await loadSummary();
  const pace = dailyPace(s.weeklyTarget);
  const top = Math.max(...s.week.map((day) => day.count), pace) * 1.15;
  return (
    <Panel title="Day by day" className="h-full">
      <div className="flex flex-1 flex-col gap-1.5">
        <div className="relative min-h-36 flex-1" role="list" aria-label="Applications sent each day this week">
          <div className="absolute inset-x-0 border-t border-dashed border-muted-foreground/50" style={{ bottom: `${(pace / top) * 100}%` }} aria-hidden="true">
            <span className="absolute right-0 bottom-0.5 bg-card pl-1 text-xs text-muted-foreground">{pace} a day</span>
          </div>
          <div className="absolute inset-0 grid grid-cols-7 gap-1.5 border-b border-input">
            {s.week.map((day) => {
              const isToday = day.date === s.today;
              const future = day.date > s.today;
              const label = WEEKDAYS[parts(day.date).weekday];
              return (
                <div key={day.date} role="listitem" aria-label={`${label}: ${future ? "to come" : plural(day.count, "application")}`} className="relative">
                  {day.count > 0 && (
                    <span
                      className={cn("absolute inset-x-0 bottom-0 mx-auto max-w-7 rounded-t-[3px]", isToday ? "bg-hue" : "bg-chart-4")}
                      style={{ height: `${(day.count / top) * 100}%` }}
                    >
                      <span className={cn("num absolute inset-x-0 -top-5 text-center text-xs", isToday ? "font-medium" : "text-muted-foreground")}>
                        {day.count}
                      </span>
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        <div className="grid grid-cols-7 gap-1.5 text-center text-xs" aria-hidden="true">
          {s.week.map((day) => (
            <span key={day.date} className={day.date === s.today ? "font-medium" : "text-muted-foreground"}>
              {WEEKDAYS[parts(day.date).weekday].slice(0, 2)}
            </span>
          ))}
        </div>
      </div>
      <Link href="/dashboard" className="-mb-2 inline-flex h-9 items-center justify-between rounded-full text-sm text-muted-foreground hover:text-foreground">
        <span>Target <span className="num text-foreground">{s.weeklyTarget}</span> a week</span>
        <span>Change</span>
      </Link>
    </Panel>
  );
}

async function Drafts() {
  const s = await loadSummary();
  return (
    <Panel title="Drafts to send" count={s.draftCount} href="/applications?status=draft" className="h-full">
      {s.drafts.length === 0 ? (
        <Empty>No drafts waiting.</Empty>
      ) : (
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-2">
          {s.drafts.map((draft) => (
            <li key={draft.id} className={rowCard}>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{draft.company}</p>
                <p className="truncate text-[13px] text-muted-foreground">{draft.position}</p>
              </div>
              <Link href={`/applications/${draft.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                Tailor and send
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

async function FollowUps() {
  const s = await loadSummary();
  return (
    <Panel title="Follow-ups due" count={s.followUps.length} href="/applications" className="h-full">
      {s.followUps.length === 0 ? (
        <Empty>Nothing to follow up today.</Empty>
      ) : (
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-2">
          {s.followUps.slice(0, 4).map((application) => (
            <li key={application.id} className={rowCard}>
              <div className="min-w-0 flex-1">
                <Link href={`/applications/${application.id}`} className="block truncate font-medium hover:underline underline-offset-4">
                  {application.company}
                </Link>
                <p className="truncate text-[13px] text-muted-foreground">{application.position}</p>
              </div>
              <span className={cn("num text-sm", application.overdue ? "text-destructive" : "text-muted-foreground")}>
                {application.overdue ? `Due ${shortDate(application.followUpOn)}` : "Today"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function PanelSkeleton({ title, rows, className }: { title: string; rows: number; className?: string }) {
  return (
    <Panel title={title} className={className}>
      <div className="grid gap-2" aria-busy="true" aria-label={`Loading ${title.toLowerCase()}`}>
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className={rowCard}>
            <div className="grid flex-1 gap-1.5">
              <span className="skeleton h-4 w-40" />
              <span className="skeleton h-3 w-56" />
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
}

/** Until setup is finished, the Today screen is the setup wizard. Every other page stays reachable. */
async function SetupGate(): Promise<null> {
  await connection();
  if (!isSetupFinished(getDb())) return redirect("/setup");
  return null;
}

export default function TodayPage() {
  return (
    <main className="mx-auto grid max-w-[1100px] grid-cols-[repeat(12,minmax(0,1fr))] gap-4">
      <Suspense fallback={null}>
        <SetupGate />
      </Suspense>
      <div className="col-span-12 mb-8 flex flex-wrap items-end justify-between gap-4 md:pt-6">
        <BlockBoundary what="today's count">
          <Greeting />
        </BlockBoundary>
        <Link href="/applications/new" className={buttonVariants()}>
          <PlusIcon data-icon="inline-start" />
          Record application
        </Link>
      </div>

      <Suspense fallback={null}>
        <SetupPrompt />
      </Suspense>

      <BlockBoundary what="the counts">
        <Suspense fallback={<TilesSkeleton />}>
          <Tiles />
        </Suspense>
      </BlockBoundary>

      <div className="col-span-12 lg:col-span-9">
        <BlockBoundary what="leads">
          <Suspense fallback={<PanelSkeleton title="Next leads" rows={4} className="h-full" />}>
            <NextLeads />
          </Suspense>
        </BlockBoundary>
      </div>
      <div className="col-span-12 lg:col-span-3">
        <BlockBoundary what="this week">
          <Suspense fallback={<PanelSkeleton title="Day by day" rows={1} className="h-full" />}>
            <ThisWeek />
          </Suspense>
        </BlockBoundary>
      </div>

      <div className="col-span-12 md:col-span-6">
        <BlockBoundary what="drafts">
          <Suspense fallback={<PanelSkeleton title="Drafts to send" rows={2} className="h-full" />}>
            <Drafts />
          </Suspense>
        </BlockBoundary>
      </div>
      <div className="col-span-12 md:col-span-6">
        <BlockBoundary what="follow-ups">
          <Suspense fallback={<PanelSkeleton title="Follow-ups due" rows={2} className="h-full" />}>
            <FollowUps />
          </Suspense>
        </BlockBoundary>
      </div>
    </main>
  );
}

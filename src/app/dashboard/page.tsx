import { LoadingBlock } from "@/components/loading-block";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { PlusIcon } from "lucide-react";
import { getDb } from "@/db/client";
import { todayIsoDate } from "@/applications/applications";
import { getDashboardStats, type DashboardStats } from "@/stats/stats";
import { ResponseRateChart, StatusBreakdownChart, WeeklyApplicationsChart, type ResponseRow } from "@/components/dashboard-charts";
import { WeeklyTargetForm } from "@/components/weekly-target-form";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** One row per CV version, named; versions that share a name are told apart by id. */
function cvVersionRows(byCvVersion: DashboardStats["byCvVersion"]): ResponseRow[] {
  const names = byCvVersion.map((row) => row.cvVersion?.name);
  return byCvVersion.map(({ cvVersion, ...rate }) => {
    if (!cvVersion) return { ...rate, label: "No CV version" };
    const shared = names.filter((name) => name === cvVersion.name).length > 1;
    return { ...rate, label: shared ? `${cvVersion.name} (#${cvVersion.id})` : cvVersion.name };
  });
}

function WeeklyCard({ stats }: { stats: DashboardStats }) {
  const thisWeek = stats.weeks[stats.weeks.length - 1].count;
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4">
        <div className="grid gap-1">
          <CardTitle>Applications per week</CardTitle>
          <CardDescription>
            {thisWeek} of {stats.weeklyTarget} this week, over the last {stats.weeks.length} weeks.
          </CardDescription>
        </div>
        <WeeklyTargetForm target={stats.weeklyTarget} />
      </CardHeader>
      <CardContent>
        <WeeklyApplicationsChart weeks={stats.weeks} target={stats.weeklyTarget} />
      </CardContent>
    </Card>
  );
}

async function Dashboard() {
  await connection();
  const stats = getDashboardStats(getDb(), { today: todayIsoDate() });
  const total = stats.statuses.reduce((sum, { count }) => sum + count, 0);

  if (total === 0) {
    return (
      <div className="space-y-4">
        <WeeklyCard stats={stats} />
        <p className="text-muted-foreground">
          No applications submitted yet (drafts are left out until they are).{" "}
          <Link href="/applications/new" className="underline">Record one</Link> to see the status breakdown and response rates.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <WeeklyCard stats={stats} />
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Status breakdown</CardTitle>
            <CardDescription>Where all {total} applications are now.</CardDescription>
          </CardHeader>
          <CardContent>
            <StatusBreakdownChart statuses={stats.statuses} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Response rate</CardTitle>
            <CardDescription>Applications that reached screening or beyond.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="grid gap-1">
              <h3 className="text-xs text-muted-foreground">By channel</h3>
              <ResponseRateChart rows={stats.byChannel.map(({ channel, ...rate }) => ({ ...rate, label: channel }))} />
            </div>
            <div className="grid gap-1">
              <h3 className="text-xs text-muted-foreground">By CV version sent</h3>
              <ResponseRateChart rows={cvVersionRows(stats.byCvVersion)} />
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <main className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Stats</h1>
        <Link href="/applications/new" className={buttonVariants()}>
          <PlusIcon data-icon="inline-start" />
          Record application
        </Link>
      </div>
      <Suspense fallback={<LoadingBlock />}>
        <Dashboard />
      </Suspense>
    </main>
  );
}

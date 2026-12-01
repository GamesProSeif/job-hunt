"use client";

import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, XAxis, YAxis } from "recharts";
import { STATUS_LABELS } from "@/applications/status";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import type { ResponseRate, StatusCount, WeekCount } from "@/stats/stats";

// Colours are theme tokens, so the charts follow light and dark mode. Ink-grey for the data, the one hue only on the
// current week: the screen's main data element.
const countConfig = { count: { label: "Applications", color: "var(--chart-4)" } } satisfies ChartConfig;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-11-30" as "Nov 30", the same on the server and in any browser. */
function shortDate(isoDate: string): string {
  const [, month, day] = isoDate.split("-").map(Number);
  return `${MONTHS[month - 1]} ${day}`;
}

const percent = (rate: number) => `${Math.round(rate * 100)}%`;

/** Applications in each week, with the weekly target as a dashed line. */
export function WeeklyApplicationsChart({ weeks, target }: { weeks: WeekCount[]; target: number }) {
  const data = weeks.map((week) => ({ ...week, label: shortDate(week.weekStart) }));
  return (
    <ChartContainer config={countConfig} className="aspect-auto h-64 w-full">
      <BarChart accessibilityLayer data={data} margin={{ top: 20, right: 8, left: -16 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={8} />
        <YAxis
          allowDecimals={false}
          tickLine={false}
          axisLine={false}
          width={40}
          domain={[0, (dataMax: number) => Math.max(dataMax, target)]}
        />
        <ChartTooltip
          cursor={false}
          content={<ChartTooltipContent labelFormatter={(_, payload) => `Week of ${payload?.[0]?.payload.label ?? ""}`} />}
        />
        <Bar dataKey="count" fill="var(--color-count)" radius={[3, 3, 0, 0]}>
          {data.map((week, i) => (
            <Cell key={week.weekStart} fill={i === data.length - 1 ? "var(--hue)" : "var(--chart-3)"} />
          ))}
        </Bar>
        <ReferenceLine
          y={target}
          stroke="var(--muted-foreground)"
          strokeDasharray="4 4"
          ifOverflow="extendDomain"
          label={{ value: `Target ${target}`, position: "insideTopLeft", fill: "var(--muted-foreground)", fontSize: 12, dy: -16 }}
        />
      </BarChart>
    </ChartContainer>
  );
}

/** A ranked row: a label, its figure, and a track whose fill is the true share (a zero has no stub). */
function BarRow({ label, share, children }: { label: string; share: number; children: React.ReactNode }) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-1.5">
      <span className="truncate text-sm" title={label}>{label}</span>
      <span className="num text-sm">{children}</span>
      <span className="col-span-2 h-1.5 overflow-hidden rounded-full bg-border" aria-hidden="true">
        <span className="block h-full rounded-full bg-chart-4" style={{ width: `${share * 100}%` }} />
      </span>
    </li>
  );
}

/** How many applications are at each status now; zeros are printed as 0. */
export function StatusBreakdownChart({ statuses }: { statuses: StatusCount[] }) {
  const total = statuses.reduce((sum, { count }) => sum + count, 0);
  return (
    <ul className="grid gap-3">
      {statuses.map(({ status, count }) => (
        <BarRow key={status} label={STATUS_LABELS[status]} share={total === 0 ? 0 : count / total}>
          {count}
        </BarRow>
      ))}
    </ul>
  );
}

/** One bar of a response rate chart: a group of applications (a channel, a CV version) and its rate. */
export type ResponseRow = ResponseRate & { label: string };

/**
 * Each group's response rate as a bar list: the label, a track whose fill is the true share (a zero has no stub), and
 * the rate with how many of its applications got a response, always printed.
 */
export function ResponseRateChart({ rows }: { rows: ResponseRow[] }) {
  return (
    <ul className="grid gap-3">
      {rows.map((row) => (
        <BarRow key={row.label} label={row.label} share={row.rate}>
          {percent(row.rate)} <span className="text-muted-foreground">· {row.responded} of {row.applied}</span>
        </BarRow>
      ))}
    </ul>
  );
}

import { and, asc, eq, gt, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { runEvents } from "@/db/schema";
import { MAX_TOOL_RESULT_LENGTH, type RunEvent, type RunEventInput, type RunEventPayload } from "./types";

/** The event as it is stored: tool results are cut to the cap, and say whether they were. */
function toPayload(input: RunEventInput): RunEventPayload {
  if (input.type !== "tool-result") return input;
  const truncated = input.output.length > MAX_TOOL_RESULT_LENGTH;
  return { ...input, output: truncated ? input.output.slice(0, MAX_TOOL_RESULT_LENGTH) : input.output, truncated };
}

type Row = typeof runEvents.$inferSelect;

function toEvent(row: Row): RunEvent {
  return { ...row.payload, type: row.type, seq: row.seq, at: row.at.toISOString() } as RunEvent;
}

/** Record an event at the end of the run's log. Returns it as stored. */
export function appendRunEvent(db: Db, runId: number, input: RunEventInput, now = new Date()): RunEvent {
  const { type, ...payload } = toPayload(input);
  return db.transaction((tx) => {
    const { last } = tx
      .select({ last: sql<number>`coalesce(max(${runEvents.seq}), 0)` })
      .from(runEvents)
      .where(eq(runEvents.runId, runId))
      .get()!;
    return toEvent(tx.insert(runEvents).values({ runId, seq: last + 1, at: now, type, payload }).returning().get());
  });
}

/** A run's events in order; with `after`, only those after that sequence number. */
export function listRunEvents(db: Db, runId: number, { after = 0 }: { after?: number } = {}): RunEvent[] {
  return db
    .select()
    .from(runEvents)
    .where(and(eq(runEvents.runId, runId), gt(runEvents.seq, after)))
    .orderBy(asc(runEvents.seq))
    .all()
    .map(toEvent);
}

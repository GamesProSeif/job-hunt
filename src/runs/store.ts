import { asc, desc, eq, inArray } from "drizzle-orm";
import type { Db } from "@/db/client";
import { runs } from "@/db/schema";
import { appendRunEvent } from "./events";
import { SWEPT_STATUSES, type RunStatus } from "./types";

/** One stored agent run. */
export type Run = typeof runs.$inferSelect;

export const INTERRUPTED_MESSAGE = "The app was closed before the run finished.";

export function getRun(db: Db, id: number): Run | undefined {
  return db.select().from(runs).where(eq(runs.id, id)).get();
}

/** Store a run. `startedAt` is set when it is stored already running. */
export function createRun(
  db: Db,
  {
    kind,
    status,
    input = null,
    now = new Date(),
    restartedFromId = null,
  }: { kind: string; status: "queued" | "running"; input?: unknown; now?: Date; restartedFromId?: number | null },
): Run {
  return db
    .insert(runs)
    .values({ kind, status, input: input ?? null, createdAt: now, startedAt: status === "running" ? now : null, restartedFromId })
    .returning()
    .get();
}

/** Every run, newest first. */
export function listRuns(db: Db): Run[] {
  return db.select().from(runs).orderBy(desc(runs.id)).all();
}

/** The run with the highest id of `kind`, if any. */
export function getLatestRun(db: Db, kind: string): Run | undefined {
  return db.select().from(runs).where(eq(runs.kind, kind)).orderBy(desc(runs.id)).limit(1).get();
}

/** Runs in any of `statuses`, oldest first. */
export function listRunsWithStatus(db: Db, ...statuses: RunStatus[]): Run[] {
  return db.select().from(runs).where(inArray(runs.status, statuses)).orderBy(asc(runs.id)).all();
}

/** Change a run's columns; returns it as updated. */
export function updateRun(db: Db, id: number, changes: Partial<Pick<Run, "status" | "startedAt" | "finishedAt" | "error" | "result">>): Run {
  return db.update(runs).set(changes).where(eq(runs.id, id)).returning().get();
}

/** The run that restarts `id`, if it was restarted. */
export function getRestartOf(db: Db, id: number): Run | undefined {
  return db.select().from(runs).where(eq(runs.restartedFromId, id)).limit(1).get();
}

/** Delete a run; its events go with it, and the leads it found stay, unlinked from it. */
export function deleteRun(db: Db, id: number): void {
  db.delete(runs).where(eq(runs.id, id)).run();
}

/**
 * On server start: every run left queued, running or waiting was lost when the app closed, so it becomes interrupted
 * (the queue does not survive a restart). Returns the runs it interrupted.
 */
export function sweepInterruptedRuns(db: Db, now = new Date()): Run[] {
  return db.transaction((tx) =>
    listRunsWithStatus(tx, ...SWEPT_STATUSES).map((run) => {
      const swept = updateRun(tx, run.id, { status: "interrupted", finishedAt: now, error: INTERRUPTED_MESSAGE });
      appendRunEvent(tx, run.id, { type: "status", state: "interrupted", message: INTERRUPTED_MESSAGE }, now);
      return swept;
    }),
  );
}

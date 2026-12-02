import type { RunKindRegistry } from "./registry";
import { RUN_LIMITS, type RunLimits } from "./scheduler";
import type { Run } from "./store";
import { isActiveStatus } from "./types";

/** Each queued run's place in line, from 1, oldest first (across kinds). */
export function queuePositions(runs: Pick<Run, "id" | "status">[]): Map<number, number> {
  const queued = runs.filter((run) => run.status === "queued").sort((a, b) => a.id - b.id);
  return new Map(queued.map((run, index) => [run.id, index + 1]));
}

export type RunUsage = {
  overall: { active: number; limit: number };
  kinds: { id: string; pluralLabel: string; active: number; queued: number; limit: number }[];
};

/** How many runs are active against the limits, overall and per registered kind. */
export function runUsage(runs: Pick<Run, "kind" | "status">[], kinds: RunKindRegistry, limits: RunLimits = RUN_LIMITS): RunUsage {
  return {
    overall: { active: runs.filter((run) => isActiveStatus(run.status)).length, limit: limits.overall },
    kinds: kinds.list().map(({ id, pluralLabel }) => ({
      id,
      pluralLabel,
      active: runs.filter((run) => run.kind === id && isActiveStatus(run.status)).length,
      queued: runs.filter((run) => run.kind === id && run.status === "queued").length,
      limit: limits.perKind,
    })),
  };
}

/** "1 of 1 lead searches, 2 of 2 overall": the kinds with an active or queued run, then the total. */
export function describeRunUsage(usage: RunUsage): string {
  const parts = usage.kinds.filter((kind) => kind.active > 0 || kind.queued > 0).map((kind) => `${kind.active} of ${kind.limit} ${kind.pluralLabel}`);
  parts.push(`${usage.overall.active} of ${usage.overall.limit} overall`);
  return parts.join(", ");
}

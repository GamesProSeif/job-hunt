import type { Db } from "@/db/client";
import { createRunKindRegistry, type RunKind } from "./registry";
import { createScheduler } from "./scheduler";
import { getRun, type Run } from "./store";
import { isFinalStatus } from "./types";

/** Start a run of `kind` on a fresh scheduler over `db` and wait for it to finish; for tests. */
export async function runToCompletion(db: Db, kind: RunKind, input?: unknown): Promise<Run> {
  const run = createScheduler({ db, kinds: createRunKindRegistry([kind]) }).start(kind.id, input);
  for (let waited = 0; waited < 1000; waited++) {
    const current = getRun(db, run.id)!;
    if (isFinalStatus(current.status)) return current;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error(`Run ${run.id} did not finish.`);
}

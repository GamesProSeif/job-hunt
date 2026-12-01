import { getDb } from "@/db/client";
import { getLeadsRun } from "@/leads/runs";
import { streamRunEvents } from "@/leads/run-events";

/**
 * A leads run's progress as server-sent events: its snapshot now, then each change, until it finishes. The leads
 * page listens while a search runs.
 */
export async function GET(request: Request, ctx: RouteContext<"/leads/runs/[id]/events">) {
  const { id } = await ctx.params;
  const runId = Number(id);
  if (!Number.isInteger(runId) || runId < 1) return new Response("Leads run not found", { status: 404 });

  const db = getDb();
  return new Response(streamRunEvents(() => getLeadsRun(db, runId), { signal: request.signal }), {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}

import { getDb } from "@/db/client";
import { listRunEvents } from "@/runs/events";
import { getRun } from "@/runs/store";
import { streamRunEvents } from "@/runs/stream";

/**
 * A run's events as server-sent events: those after `?after=` (or the `Last-Event-ID` a reconnecting browser sends),
 * then each new one, until the run reaches a final status.
 */
export async function GET(request: Request, ctx: RouteContext<"/runs/[id]/events">) {
  const { id } = await ctx.params;
  const runId = Number(id);
  if (!Number.isInteger(runId) || runId < 1) return new Response("Run not found", { status: 404 });

  const requested = Number(new URL(request.url).searchParams.get("after") ?? request.headers.get("last-event-id") ?? 0);
  const after = Number.isInteger(requested) && requested > 0 ? requested : 0;

  const db = getDb();
  const source = {
    getStatus: () => getRun(db, runId)?.status,
    getEvents: (from: number) => listRunEvents(db, runId, { after: from }),
  };
  return new Response(streamRunEvents(source, { after, signal: request.signal }), {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}

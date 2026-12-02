import { connection } from "next/server";
import { countWaitingRuns } from "@/runs/runner";

/** How many runs are waiting for the user's answers, as `{ count }`: the nav badge polls it. */
export async function GET() {
  await connection();
  return Response.json({ count: countWaitingRuns() });
}

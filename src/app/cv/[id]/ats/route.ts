import { getDb } from "@/db/client";
import { findCvVersion } from "@/cv/versions";
import { checkCv } from "@/ats/check";
import { getPageLimit } from "@/settings/page-limit";

/**
 * Run the structure checks on the CV version's PDF, against the user's page limit. Responds with the `AtsReport` as
 * JSON (the same report `yarn cv ats` prints).
 */
export async function POST(_request: Request, ctx: RouteContext<"/cv/[id]/ats">) {
  const { id } = await ctx.params;
  const version = findCvVersion(getDb(), id);
  if (!version) return new Response("CV version not found", { status: 404 });
  return Response.json(await checkCv(version.cv, getPageLimit(getDb())), { headers: { "Cache-Control": "no-store" } });
}

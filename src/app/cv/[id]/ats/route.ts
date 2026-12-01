import { getDb } from "@/db/client";
import { findCvVersion } from "@/cv/versions";
import { checkCv } from "@/ats/check";
import { getPageLimit } from "@/settings/page-limit";

/**
 * Run the ATS check on the CV version's PDF, against the user's page limit. Body: `{ "jobDescription"?: string }`.
 * Responds with the `AtsReport` as JSON (the same report `yarn cv ats` prints).
 */
export async function POST(request: Request, ctx: RouteContext<"/cv/[id]/ats">) {
  const { id } = await ctx.params;
  const version = findCvVersion(getDb(), id);
  if (!version) return new Response("CV version not found", { status: 404 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new Response('Expected a JSON body: { "jobDescription"?: string }', { status: 400 });
  }
  const jobDescription =
    typeof body === "object" && body !== null && "jobDescription" in body && typeof body.jobDescription === "string"
      ? body.jobDescription
      : undefined;
  return Response.json(await checkCv(version.cv, getPageLimit(getDb()), jobDescription), { headers: { "Cache-Control": "no-store" } });
}

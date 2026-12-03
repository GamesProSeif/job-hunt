import { connection } from "next/server";
import { exportData } from "@/db/archive";
import { getDb } from "@/db/client";
import { appVersion } from "@/platform/app-version";
import { appPaths } from "@/platform/paths";

/** Export my data: the archive of everything the app holds, as a download. */
export async function GET() {
  await connection();
  const now = new Date();
  const archive = await exportData(getDb(), appPaths(), { appVersion: appVersion(), now });
  const fileName = `job-hunt-data-${now.toISOString().slice(0, 10)}.zip`;
  return new Response(Buffer.from(archive), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "no-store",
    },
  });
}

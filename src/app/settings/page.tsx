import { LoadingBlock } from "@/components/loading-block";
import { Suspense } from "react";
import { connection } from "next/server";
import { getDb } from "@/db/client";
import { getPageLimit } from "@/settings/page-limit";
import { PageHeader } from "@/components/app-shell";
import { PageLimitForm } from "@/components/page-limit-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

async function CvSettings() {
  await connection();
  return (
    <Card>
      <CardHeader>
        <CardTitle>CVs</CardTitle>
        <CardDescription>
          The most pages a CV version may run to. Exporting, the ATS check and tailoring warn about a CV past it. The
          master profile has no limit, and cover letters stay at one page.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <PageLimitForm pageLimit={getPageLimit(getDb())} />
      </CardContent>
    </Card>
  );
}

export default function SettingsPage() {
  return (
    <main className="space-y-6">
      <PageHeader title="Settings" />
      <Suspense fallback={<LoadingBlock />}>
        <CvSettings />
      </Suspense>
    </main>
  );
}

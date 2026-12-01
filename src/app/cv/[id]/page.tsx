import { LoadingBlock } from "@/components/loading-block";
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getDb } from "@/db/client";
import { cvPdfFileName, findCvVersion } from "@/cv/versions";
import { renderCvHtml } from "@/cv/render-html";
import { PAGE } from "@/cv/harvard";
import { ExportPdfButton } from "@/components/export-pdf-button";
import { isCvVersionInUse } from "@/cv/manage-versions";
import { DuplicateVersionButton } from "@/components/duplicate-version-button";
import { VersionDetailsForm } from "@/components/version-details-form";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AtsCheckPanel } from "@/components/ats-check-panel";
import { buttonVariants } from "@/components/ui/button";
import { PencilIcon } from "lucide-react";
import { getPageLimit } from "@/settings/page-limit";

async function CvPreview({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const version = findCvVersion(getDb(), id);
  if (!version) notFound();
  const inUse = isCvVersionInUse(getDb(), version.id);

  return (
    <main className="space-y-4">
      <Link href="/cv" className="text-sm text-muted-foreground hover:underline">← CV versions</Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{version.name}</h1>
          <p className="text-muted-foreground">{version.targetRole ?? "No target role"}</p>
        </div>
        <div className="flex items-start gap-2">
          {!inUse && (
            <Link href={`/cv/${version.id}/edit`} className={buttonVariants({ size: "sm" })}>
              <PencilIcon data-icon="inline-start" />
              Edit CV
            </Link>
          )}
          <DuplicateVersionButton versionId={version.id} />
          <ExportPdfButton versionId={version.id} fileName={cvPdfFileName(version)} pageLimit={getPageLimit(getDb())} />
        </div>
      </div>
      {inUse ? (
        <Alert>
          <AlertTitle>Used in an application</AlertTitle>
          <AlertDescription>This version is fixed so the application keeps the CV that was sent. Duplicate it to make changes.</AlertDescription>
        </Alert>
      ) : (
        <VersionDetailsForm versionId={version.id} name={version.name} targetRole={version.targetRole} />
      )}
      <iframe
        title={`${version.name} preview`}
        srcDoc={renderCvHtml(version.cv)}
        className="w-full rounded-md border bg-white"
        style={{ height: `calc(${PAGE.height} + 32px)` }}
      />
      <AtsCheckPanel versionId={version.id} />
    </main>
  );
}

export default function CvVersionPage({ params }: PageProps<"/cv/[id]">) {
  return (
    <Suspense fallback={<LoadingBlock />}>
      <CvPreview params={params} />
    </Suspense>
  );
}

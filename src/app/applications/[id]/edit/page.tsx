import { LoadingBlock } from "@/components/loading-block";
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getDb } from "@/db/client";
import { findApplication, listApplicationChannels } from "@/applications/applications";
import { listCvVersions } from "@/cv/versions";
import { ApplicationForm } from "@/components/application-form";

async function EditApplicationForm({ params }: Pick<PageProps<"/applications/[id]/edit">, "params">) {
  await connection();
  const { id } = await params;
  const db = getDb();
  const application = findApplication(db, id);
  if (!application) notFound();

  return (
    <main className="space-y-4">
      <Link href={`/applications/${application.id}`} className="text-sm text-muted-foreground hover:underline">
        ← {application.company}
      </Link>
      <h1 className="text-2xl font-semibold">{application.draft ? "Edit draft application" : "Edit application"}</h1>
      <ApplicationForm
        applicationId={application.id}
        draft={application.draft}
        initial={{
          company: application.company,
          position: application.position,
          postingUrl: application.postingUrl ?? "",
          channel: application.channel,
          appliedOn: application.appliedOn,
          jobDescription: application.jobDescription,
          cvVersionId: application.cvVersionId === null ? "" : String(application.cvVersionId),
        }}
        cvVersions={listCvVersions(db).reverse().map(({ id, name }) => ({ id, name }))}
        usedChannels={listApplicationChannels(db)}
      />
    </main>
  );
}

export default function EditApplicationPage({ params }: PageProps<"/applications/[id]/edit">) {
  return (
    <Suspense fallback={<LoadingBlock />}>
      <EditApplicationForm params={params} />
    </Suspense>
  );
}

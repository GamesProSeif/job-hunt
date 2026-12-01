import { LoadingBlock } from "@/components/loading-block";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { getDb } from "@/db/client";
import { listApplicationChannels, todayIsoDate } from "@/applications/applications";
import { listCvVersions } from "@/cv/versions";
import { ApplicationForm } from "@/components/application-form";

async function NewApplicationForm() {
  await connection();
  const db = getDb();
  const cvVersions = listCvVersions(db).reverse().map(({ id, name }) => ({ id, name }));
  return (
    <ApplicationForm
      initial={{
        company: "",
        position: "",
        postingUrl: "",
        channel: "",
        appliedOn: todayIsoDate(),
        jobDescription: "",
        cvVersionId: cvVersions[0] ? String(cvVersions[0].id) : "",
      }}
      cvVersions={cvVersions}
      usedChannels={listApplicationChannels(db)}
    />
  );
}

export default function NewApplicationPage() {
  return (
    <main className="space-y-4">
      <Link href="/applications" className="text-sm text-muted-foreground hover:underline">← Applications</Link>
      <h1 className="text-2xl font-semibold">Record an application</h1>
      <Suspense fallback={<LoadingBlock />}>
        <NewApplicationForm />
      </Suspense>
    </main>
  );
}

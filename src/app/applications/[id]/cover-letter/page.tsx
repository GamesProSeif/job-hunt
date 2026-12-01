import { LoadingBlock } from "@/components/loading-block";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getDb } from "@/db/client";
import { findApplication } from "@/applications/applications";
import { coverLetterSender, getCoverLetter, NoCvForCoverLetterError } from "@/cover-letters/cover-letters";
import { coverLetterToDraft, starterCoverLetter } from "@/cover-letters/draft";
import { carlitoFontCss } from "@/cv/render-html";
import { CoverLetterEditor } from "@/components/cover-letter-editor";
import { NoCvVersionMessage } from "@/components/no-cv-version-message";

async function Editor({ params }: Pick<PageProps<"/applications/[id]/cover-letter">, "params">) {
  await connection();
  const { id } = await params;
  const db = getDb();
  const application = findApplication(db, id);
  if (!application) notFound();
  const record = getCoverLetter(db, application.id);
  let sender;
  try {
    sender = coverLetterSender(db, application);
  } catch (error) {
    if (!(error instanceof NoCvForCoverLetterError)) throw error;
    return (
      <main className="space-y-4">
        <h1 className="text-2xl font-semibold">Write cover letter</h1>
        <NoCvVersionMessage />
      </main>
    );
  }

  return (
    <main>
      <CoverLetterEditor
        applicationId={application.id}
        applicationLabel={`${application.position} at ${application.company}`}
        initial={record ? coverLetterToDraft(record.letter) : starterCoverLetter(application.company)}
        exists={record !== undefined}
        sender={sender}
        date={application.appliedOn}
        fontCss={carlitoFontCss()}
      />
    </main>
  );
}

export default function CoverLetterPage({ params }: PageProps<"/applications/[id]/cover-letter">) {
  return (
    <Suspense fallback={<LoadingBlock />}>
      <Editor params={params} />
    </Suspense>
  );
}

import { LoadingBlock } from "@/components/loading-block";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getDb } from "@/db/client";
import { findApplication } from "@/applications/applications";
import { coverLetterSender, getCoverLetter, NoCvForCoverLetterError } from "@/cover-letters/cover-letters";
import { COVER_LETTER_BLOCKER_MESSAGES, coverLetterBlocker } from "@/cover-letters/cover-letter-context";
import { getActiveCoverLetterRun, listCoverLetterRuns } from "@/cover-letters/cover-letter-run";
import type { CoverLetterRunResult } from "@/cover-letters/write-cover-letter";
import { getMasterProfile } from "@/cv/master-profile";
import { listRunEvents } from "@/runs/events";
import { queuePositions } from "@/runs/queue";
import { listRuns } from "@/runs/store";
import { toRunSummary } from "@/runs/view";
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

  const blocker = coverLetterBlocker(application, { hasMasterProfile: getMasterProfile(db) !== undefined });
  // The active run, or else the latest one: the editor shows its progress, and loads the letter a succeeded one saved.
  const run = getActiveCoverLetterRun(db, application.id) ?? listCoverLetterRuns(db, application.id)[0];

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
        blocker={blocker && COVER_LETTER_BLOCKER_MESSAGES[blocker]}
        run={run ? toRunSummary(run, queuePositions(listRuns(db))) : null}
        events={run && run.status !== "succeeded" ? listRunEvents(db, run.id) : []}
        result={run?.status === "succeeded" ? (run.result as CoverLetterRunResult | null) : null}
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

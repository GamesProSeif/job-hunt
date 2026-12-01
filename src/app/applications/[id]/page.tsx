import { LoadingBlock } from "@/components/loading-block";
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { FileTextIcon, PencilIcon } from "lucide-react";
import { getDb } from "@/db/client";
import { findApplication, todayIsoDate } from "@/applications/applications";
import { followUpState, listStatusHistory } from "@/applications/pipeline";
import { STATUS_LABELS } from "@/applications/status";
import { FollowUpForm, NotesForm, RemoveStatusChangeButton, StatusChangeForm, SubmitDraftForm } from "@/components/application-pipeline";
import { ApplicationBadge } from "@/components/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { NoCvVersionMessage } from "@/components/no-cv-version-message";
import { NoCvForCoverLetterError, printableCoverLetter } from "@/cover-letters/cover-letters";
import { coverLetterCss, coverLetterMarkup } from "@/cover-letters/markup";
import { carlitoFontCss } from "@/cv/render-html";
import { LivePreview } from "@/components/cv-editor/live-preview";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { getLatestAiAtsCheck } from "@/tailoring/ai-ats";
import { AiAtsCard } from "@/components/ai-ats-card";
import { ArchiveApplicationButton } from "@/components/archive-application-button";
import { Badge } from "@/components/ui/badge";

const linkButtonClass = cn(buttonVariants({ variant: "outline", size: "sm" }));

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** The application's cover letter as it prints, with links to edit it and open its PDF; or a link to write one. */
function CoverLetterCard({ applicationId }: { applicationId: number }) {
  const editHref = `/applications/${applicationId}/cover-letter`;
  let printable;
  try {
    printable = printableCoverLetter(getDb(), applicationId);
  } catch (error) {
    if (!(error instanceof NoCvForCoverLetterError)) throw error;
    return (
      <Card>
        <CardHeader>
          <CardTitle>Cover letter</CardTitle>
        </CardHeader>
        <CardContent>
          <NoCvVersionMessage />
        </CardContent>
      </Card>
    );
  }
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle>Cover letter</CardTitle>
        {printable && (
          <div className="flex gap-2">
            <Link href={editHref} className={linkButtonClass}>
              <PencilIcon data-icon="inline-start" />
              Edit
            </Link>
            <a href={`/applications/${applicationId}/cover-letter/pdf`} target="_blank" className={linkButtonClass}>PDF</a>
          </div>
        )}
      </CardHeader>
      <CardContent>
        {printable ? (
          // Grows to the letter's full length, so a letter running past one page shows whole.
          <LivePreview markup={coverLetterMarkup(printable)} css={coverLetterCss} title="Cover letter preview" fontCss={carlitoFontCss()} />
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-muted-foreground">None yet.</p>
            <Link href={editHref} className={linkButtonClass}>
              <FileTextIcon data-icon="inline-start" />
              Write cover letter
            </Link>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

async function ApplicationDetails({ params, searchParams }: PageProps<"/applications/[id]">) {
  await connection();
  const { id } = await params;
  // Set when the draft was just made from a lead whose posting could not be read.
  const jobDescriptionMissing = (await searchParams).jd === "missing";
  const db = getDb();
  const application = findApplication(db, id);
  if (!application) notFound();
  const { cvVersion } = application;
  const history = listStatusHistory(db, application.id);
  const followUp = followUpState(application, todayIsoDate());
  const aiAts = getLatestAiAtsCheck(db, application.id);

  return (
    <main className="space-y-4">
      <Link href="/applications" className="text-sm text-muted-foreground hover:underline">← Applications</Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold">{application.position}</h1>
            <ApplicationBadge status={application.status} draft={application.draft} />
            {application.archivedAt && <Badge variant="outline">Archived</Badge>}
          </div>
          <p className="text-muted-foreground">{application.company}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ArchiveApplicationButton applicationId={application.id} archived={application.archivedAt !== null} />
          <Link href={`/applications/${application.id}/edit`} className={linkButtonClass}>
            <PencilIcon data-icon="inline-start" />
            Edit
          </Link>
        </div>
      </div>
      {jobDescriptionMissing && !application.jobDescription && (
        <Alert>
          <AlertTitle>No job description yet</AlertTitle>
          <AlertDescription>
            The posting could not be read. Open it, copy the job description, and paste it in with Edit, so the CV can be
            tailored against it.
          </AlertDescription>
        </Alert>
      )}
      <Card>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-2">
            <Detail label="Channel">{application.channel}</Detail>
            <Detail label={application.draft ? "Drafted on" : "Date applied"}>{application.appliedOn}</Detail>
            <Detail label="Posting">
              {application.postingUrl ? (
                <a href={application.postingUrl} target="_blank" rel="noreferrer" className="break-all hover:underline">
                  {application.postingUrl}
                </a>
              ) : (
                <span className="text-muted-foreground">-</span>
              )}
            </Detail>
            <Detail label="CV version">
              {cvVersion ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span>{cvVersion.name}</span>
                  <Link href={`/cv/${cvVersion.id}`} className={linkButtonClass}>Preview</Link>
                  <a href={`/cv/${cvVersion.id}/pdf`} target="_blank" className={linkButtonClass}>PDF</a>
                </div>
              ) : (
                <span className="text-muted-foreground">None</span>
              )}
            </Detail>
          </dl>
        </CardContent>
      </Card>
      {aiAts && <AiAtsCard check={aiAts} currentCvVersionId={application.cvVersionId} />}
      <CoverLetterCard applicationId={application.id} />
      <Card>
        <CardHeader>
          <CardTitle>Pipeline</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          {application.draft ? (
            <>
              <p className="text-sm text-muted-foreground">
                A draft: not sent yet, so it is left out of the stats and its CV version can still change. Tailor the CV
                (<code>yarn -s cv tailor show {application.id}</code>), then mark it as submitted on the day you apply.
              </p>
              <SubmitDraftForm applicationId={application.id} today={todayIsoDate()} />
            </>
          ) : (
            <>
              <ol className="space-y-2">
                {history.map((entry) => (
                  <li key={entry.id ?? "applied"} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    <span className="w-24 shrink-0 tabular-nums text-muted-foreground">{entry.changedOn}</span>
                    <span className="font-medium">{STATUS_LABELS[entry.status]}</span>
                    {entry.note && <span className="text-muted-foreground">{entry.note}</span>}
                    {entry.id !== null && (
                      <RemoveStatusChangeButton
                        applicationId={application.id}
                        changeId={entry.id}
                        label={`${STATUS_LABELS[entry.status]} on ${entry.changedOn}`}
                      />
                    )}
                  </li>
                ))}
              </ol>
              {/* Keyed by the status so the form's defaults move on after a change is recorded. */}
              <StatusChangeForm key={application.status} applicationId={application.id} current={application.status} today={todayIsoDate()} />
            </>
          )}
          <FollowUpForm key={application.followUpOn} applicationId={application.id} followUpOn={application.followUpOn} />
          {followUp && (
            <p className="text-sm font-medium text-destructive">
              {followUp === "overdue" ? `Follow-up overdue since ${application.followUpOn}.` : "Follow up today."}
            </p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Notes</CardTitle>
        </CardHeader>
        <CardContent>
          <NotesForm applicationId={application.id} notes={application.notes} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Job description</CardTitle>
        </CardHeader>
        <CardContent>
          {application.jobDescription ? (
            <p className="whitespace-pre-wrap text-sm">{application.jobDescription}</p>
          ) : (
            <p className="text-sm text-muted-foreground">None recorded.</p>
          )}
        </CardContent>
      </Card>
    </main>
  );
}

export default function ApplicationPage({ params, searchParams }: PageProps<"/applications/[id]">) {
  return (
    <Suspense fallback={<LoadingBlock />}>
      <ApplicationDetails params={params} searchParams={searchParams} />
    </Suspense>
  );
}

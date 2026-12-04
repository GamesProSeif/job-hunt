import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { checkClaudeCode } from "@/agent/claude-code-check";
import { displayToken, getTokenStore } from "@/agent/token-store";
import { getDb } from "@/db/client";
import { toFormValues } from "@/app/leads/preferences-form";
import { CvEditor } from "@/components/cv-editor";
import { LoadingBlock } from "@/components/loading-block";
import { Logo } from "@/components/logo";
import { ClaudeStep } from "@/components/setup/claude-step";
import { CvStep } from "@/components/setup/cv-step";
import { ImportStep } from "@/components/setup/import-step";
import { InterviewStep } from "@/components/setup/interview-step";
import { SetupStepper } from "@/components/setup/setup-stepper";
import { TargetsStep } from "@/components/setup/targets-step";
import { Card, CardContent } from "@/components/ui/card";
import { getMasterProfile } from "@/cv/master-profile";
import { renderCvHtml } from "@/cv/render-html";
import { renderPdf } from "@/cv/render-pdf";
import { listCvVersions } from "@/cv/versions";
import { getSearchPreferences } from "@/leads/preferences";
import { listRunEvents } from "@/runs/events";
import { queuePositions } from "@/runs/queue";
import { getScheduler } from "@/runs/runner";
import { listRuns } from "@/runs/store";
import { toRunSummary } from "@/runs/view";
import { getPageLimit } from "@/settings/page-limit";
import { getDefaultCvVersion } from "@/setup/default-cv-version";
import { isClaudeTokenTested, isSetupStep, getSetupState, SETUP_STEPS, STEP_TITLES, stepHref, type SetupStep } from "@/setup/setup-state";
import { getLatestSetupExtractionRun } from "@/setup/setup-extraction-run";

const DESCRIPTIONS: Record<SetupStep, string> = {
  claude: "The app runs its agents on your own Claude subscription.",
  import: "Start from a CV you already have. You can skip this and fill in your master profile by hand.",
  interview: "Claude asks what your CV does not say.",
  review: "Your master profile is the complete record every CV version is cut down from. Check it and add what is missing.",
  targets: "Where and what you are looking for.",
  cv: "The page limit, and the first CV version to cut down from your master profile.",
};

/** The default CV version's rendered page count, or null when there is none or it cannot be rendered. */
async function renderedPageCount(cv: Parameters<typeof renderCvHtml>[0] | undefined): Promise<number | null> {
  if (!cv) return null;
  try {
    return (await renderPdf(renderCvHtml(cv))).pageCount;
  } catch {
    return null;
  }
}

async function StepBody({ step, standalone }: { step: SetupStep; standalone: boolean }) {
  const db = getDb();
  switch (step) {
    case "claude": {
      const [check, token] = [await checkClaudeCode(), getTokenStore().get()];
      return <ClaudeStep claudeCodeError={check.ok ? null : check.error} maskedToken={token ? displayToken(token) : null} tested={isClaudeTokenTested(db)} standalone={standalone} />;
    }
    case "import":
      return <ImportStep standalone={standalone} />;
    case "interview": {
      getScheduler(); // Interrupts runs the last process left active, before the latest one is shown.
      const run = getLatestSetupExtractionRun(db);
      return <InterviewStep run={run ? toRunSummary(run, queuePositions(listRuns(db))) : null} events={run ? listRunEvents(db, run.id) : []} standalone={standalone} />;
    }
    case "review":
      return null; // Rendered by the page itself: the editor takes the whole width.
    case "targets":
      return (
        <TargetsStep
          initial={toFormValues(getSearchPreferences(db))}
          cvVersions={listCvVersions(db).map(({ id, name }) => ({ id, name }))}
          standalone={standalone}
        />
      );
    case "cv": {
      const version = getDefaultCvVersion(db);
      return (
        <CvStep
          pageLimit={getPageLimit(db)}
          version={version ? { id: version.id, name: version.name } : null}
          pageCount={await renderedPageCount(version?.cv)}
          hasMasterProfile={getMasterProfile(db) !== undefined}
          standalone={standalone}
        />
      );
    }
  }
}

async function SetupStepPage({ params, searchParams }: { params: Promise<{ step: string }>; searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  await connection();
  const { step } = await params;
  const { from } = await searchParams;
  if (!isSetupStep(step)) notFound();
  const db = getDb();
  const state = getSetupState(db);
  // A step opened from Settings (or after setup is finished) runs on its own and returns to Settings.
  const standalone = from === "settings" || state.finished;
  const index = SETUP_STEPS.indexOf(step);
  const previous = SETUP_STEPS[index - 1];

  const header = (
    <div className="space-y-4">
      <div>
        {standalone ? (
          <Link href="/settings" className="text-sm text-muted-foreground hover:underline">
            ← Settings
          </Link>
        ) : previous ? (
          <Link href={stepHref(previous)} className="text-sm text-muted-foreground hover:underline">
            ← {STEP_TITLES[previous]}
          </Link>
        ) : (
          <span className="text-sm text-muted-foreground">Welcome</span>
        )}
        <div className="flex items-center gap-3">
          <Logo className="size-10" />
          <h1 className="text-2xl font-semibold tracking-tight">{standalone ? STEP_TITLES[step] : `Set up: ${STEP_TITLES[step]}`}</h1>
        </div>
        <p className="text-sm text-muted-foreground">
          {standalone ? "" : `Step ${index + 1} of ${SETUP_STEPS.length}. `}
          {DESCRIPTIONS[step]}
        </p>
      </div>
      <SetupStepper current={step} doneSteps={state.doneSteps} standalone={standalone} />
    </div>
  );

  if (step === "review") {
    return (
      <main className="space-y-4">
        {header}
        <CvEditor
          target={{ kind: "master-profile" }}
          cv={getMasterProfile(db) ?? null}
          hosted={{ step: "review", standalone, heading: "Master profile", backHref: standalone ? "/settings" : stepHref("interview"), backLabel: standalone ? "Settings" : STEP_TITLES.interview }}
        />
      </main>
    );
  }

  return (
    <main className="max-w-3xl space-y-6">
      {header}
      <Card>
        <CardContent className="pt-4">
          <StepBody step={step} standalone={standalone} />
        </CardContent>
      </Card>
    </main>
  );
}

export default function SetupStepRoute({ params, searchParams }: PageProps<"/setup/[step]">) {
  return (
    <Suspense fallback={<LoadingBlock />}>
      <SetupStepPage params={params} searchParams={searchParams} />
    </Suspense>
  );
}

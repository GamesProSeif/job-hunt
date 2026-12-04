import { LoadingBlock } from "@/components/loading-block";
import { Suspense } from "react";
import { connection } from "next/server";
import { getDb } from "@/db/client";
import { getTaskModel, TASKS, type ModelId, type TaskId } from "@/agent/task-models";
import { TaskModelsForm } from "@/components/task-models-form";
import { getPageLimit } from "@/settings/page-limit";
import { PageHeader } from "@/components/app-shell";
import { PageLimitForm } from "@/components/page-limit-form";
import Link from "next/link";
import { SETUP_STEPS, STEP_TITLES, stepHref } from "@/setup/setup-state";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DataSettings } from "@/components/data-settings";
import { DiagnosticsSettings } from "@/components/diagnostics-settings";
import { appVersion } from "@/platform/app-version";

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

/** Setup, one step at a time: each opens on its own and returns here. */
function SetupSettings() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Setup</CardTitle>
        <CardDescription>Open any step of setup again: your Claude token, importing a CV, the gap interview, your master profile, job targets and CV settings.</CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="grid gap-2 sm:grid-cols-2">
          {SETUP_STEPS.map((step, index) => (
            <li key={step}>
              <Link href={stepHref(step, true)} className="flex items-center gap-3 rounded-lg border px-4 py-2.5 text-sm hover:bg-muted/50">
                <span className="flex size-5 items-center justify-center rounded-full bg-muted text-xs">{index + 1}</span>
                {STEP_TITLES[step]}
              </Link>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}

async function ModelSettings() {
  await connection();
  const db = getDb();
  const models = Object.fromEntries(TASKS.map((task) => [task.id, getTaskModel(db, task.id)])) as Record<TaskId, ModelId>;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Claude models</CardTitle>
        <CardDescription>The model each task uses. Opus is the most capable, Haiku the fastest; a change applies from the next run.</CardDescription>
      </CardHeader>
      <CardContent>
        <TaskModelsForm models={models} />
      </CardContent>
    </Card>
  );
}

function YourData() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Your data</CardTitle>
        <CardDescription>Move everything to another computer, or keep a copy of it.</CardDescription>
      </CardHeader>
      <CardContent>
        <DataSettings />
      </CardContent>
    </Card>
  );
}

function Diagnostics() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Diagnostics</CardTitle>
        <CardDescription>
          When something goes wrong, copy the app and Claude Code versions and the recent errors to send with your question. Names, contact details, links,
          CV text and tokens are removed first. Nothing is ever sent anywhere by the app.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <DiagnosticsSettings />
      </CardContent>
    </Card>
  );
}

/** The running version, read at request time: the Windows app's own version, or package.json's in development. */
async function About() {
  await connection();
  return (
    <Card>
      <CardHeader>
        <CardTitle>About</CardTitle>
        <CardDescription>
          Job Hunt <span className="font-medium text-foreground">{appVersion()}</span>. The Windows app checks for a new version each time it starts and
          downloads it in the background, then asks to restart; if you choose Later, it installs when you next quit.
        </CardDescription>
      </CardHeader>
    </Card>
  );
}

export default function SettingsPage() {
  return (
    <main className="space-y-6">
      <PageHeader title="Settings" />
      <SetupSettings />
      <Suspense fallback={<LoadingBlock />}>
        <CvSettings />
      </Suspense>
      <Suspense fallback={<LoadingBlock />}>
        <ModelSettings />
      </Suspense>
      <YourData />
      <Diagnostics />
      <Suspense fallback={<LoadingBlock />}>
        <About />
      </Suspense>
    </main>
  );
}

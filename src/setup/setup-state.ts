import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { settings } from "@/db/schema";

/** The steps of setup, in order. The id is the step's path: `/setup/<id>`. */
export const SETUP_STEPS = ["claude", "import", "interview", "review", "targets", "cv"] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

export const STEP_TITLES: Record<SetupStep, string> = {
  claude: "Claude",
  import: "Import",
  interview: "Gap interview",
  review: "Review",
  targets: "Job targets",
  cv: "CV settings",
};

export const isSetupStep = (value: string): value is SetupStep => (SETUP_STEPS as readonly string[]).includes(value);

/** The step after `step`, or null after the last one. */
export function nextStep(step: SetupStep): SetupStep | null {
  return SETUP_STEPS[SETUP_STEPS.indexOf(step) + 1] ?? null;
}

/** The page of a step. A step opened on its own (from Settings) says so, and returns to Settings when done. */
export function stepHref(step: SetupStep, standalone = false): string {
  return `/setup/${step}${standalone ? "?from=settings" : ""}`;
}

const FINISHED_KEY = "setup:finished";
const STEPS_KEY = "setup:steps";
const TESTED_KEY = "setup:claude-tested";

function read(db: Db, key: string): unknown {
  return db.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).get()?.value;
}

function write(db: Db, key: string, value: unknown): void {
  db.insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } })
    .run();
}

/** What setup remembers: whether it was finished, and the steps the user pressed Next on. */
export type SetupState = { finished: boolean; doneSteps: SetupStep[] };

/** Whether setup was finished: set by the Finish button, never worked out from the data. */
export function isSetupFinished(db: Db): boolean {
  return read(db, FINISHED_KEY) === true;
}

export function getSetupState(db: Db): SetupState {
  const stored = read(db, STEPS_KEY);
  const done = new Set(Array.isArray(stored) ? stored : []);
  return { finished: isSetupFinished(db), doneSteps: SETUP_STEPS.filter((step) => done.has(step)) };
}

/** Record that the user finished `step` (pressed Next on it). */
export function markStepDone(db: Db, step: SetupStep): void {
  const { doneSteps } = getSetupState(db);
  if (!doneSteps.includes(step)) write(db, STEPS_KEY, SETUP_STEPS.filter((s) => s === step || doneSteps.includes(s)));
}

/** The first step not yet done: where `/setup` opens. The last step when every step is done. */
export function firstUndoneStep({ doneSteps }: SetupState): SetupStep {
  return SETUP_STEPS.find((step) => !doneSteps.includes(step)) ?? SETUP_STEPS[SETUP_STEPS.length - 1];
}

/** Finish setup: `/` shows the dashboard from now on. */
export function finishSetup(db: Db): void {
  write(db, FINISHED_KEY, true);
}

/** Whether the saved token passed the test call. Cleared when the token is replaced or removed. */
export function isClaudeTokenTested(db: Db): boolean {
  return read(db, TESTED_KEY) === true;
}

export function setClaudeTokenTested(db: Db, tested: boolean): void {
  write(db, TESTED_KEY, tested);
}

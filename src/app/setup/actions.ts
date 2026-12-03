"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { checkClaudeCode, type ClaudeCodeError } from "@/agent/claude-code-check";
import { testClaudeToken } from "@/agent/claude-token-test";
import { getTokenStore } from "@/agent/token-store";
import { getMasterProfile } from "@/cv/master-profile";
import { getDb } from "@/db/client";
import { getSearchPreferences, isSearchPreferencesComplete } from "@/leads/preferences";
import { setPageLimit, PageLimitValidationError } from "@/settings/page-limit";
import { describeReadError, readCvText } from "@/setup/read-cv-text";
import { ensureDefaultCvVersion } from "@/setup/default-cv-version";
import { finishSetup, isClaudeTokenTested, isSetupStep, markStepDone, nextStep, setClaudeTokenTested, stepHref, type SetupStep } from "@/setup/setup-state";
import { startSetupExtraction } from "@/setup/setup-extraction-run";
import { joinImportedText, MAX_IMPORT_TEXT_CHARS } from "@/setup/import-text";

/** A step action's refusal. A step action that goes through ends in a redirect, so it never returns success. */
export type StepError = { status: "error"; message: string };

/** Where the user goes when `step` is done: the next step, or back to Settings for a step opened on its own. */
function leave(step: SetupStep, standalone: boolean): never {
  const next = nextStep(step);
  redirect(standalone || !next ? "/settings" : stepHref(next));
}

// --- Step 1: Claude ---------------------------------------------------------------------------------------------

/** Whether the token was saved, or why not. A token that fails the test call is not kept. */
export type SaveTokenResult =
  | { status: "saved" }
  /** Claude Code is missing or too old; the token was not saved, and the field stays disabled. */
  | { status: "claude-code"; error: ClaudeCodeError }
  | { status: "error"; message: string };

/** Check Claude Code, save the pasted token and test it with a minimal Haiku call. The error never holds the token. */
export async function saveTokenAction(token: string): Promise<SaveTokenResult> {
  const check = await checkClaudeCode();
  if (!check.ok) return { status: "claude-code", error: check.error };
  const store = getTokenStore();
  const previous = store.get();
  try {
    store.set(token);
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "The token cannot be saved." };
  }
  const tested = await testClaudeToken({ executablePath: check.path });
  const db = getDb();
  if (!tested.ok) {
    if (previous) store.set(previous);
    else store.clear();
    return { status: "error", message: tested.message };
  }
  setClaudeTokenTested(db, true);
  refresh();
  return { status: "saved" };
}

/** Test the saved token again (a token saved before setup existed was never tested). */
export async function testSavedTokenAction(): Promise<SaveTokenResult> {
  const check = await checkClaudeCode();
  if (!check.ok) return { status: "claude-code", error: check.error };
  const tested = await testClaudeToken({ executablePath: check.path });
  if (!tested.ok) return { status: "error", message: tested.message };
  setClaudeTokenTested(getDb(), true);
  refresh();
  return { status: "saved" };
}

/** Forget the saved token: agent runs fail with `MissingTokenError`, which points back here. */
export async function removeTokenAction(): Promise<void> {
  getTokenStore().clear();
  setClaudeTokenTested(getDb(), false);
  refresh();
}

// --- Next on a step -----------------------------------------------------------------------------------------------

/**
 * Press Next on a step: check what the step needs, record it as done and go on (to the next step, or back to Settings
 * for a step opened on its own). The Finish button of the last step is `finishSetupAction`.
 */
export async function completeStepAction(step: string, standalone: boolean): Promise<StepError> {
  if (!isSetupStep(step)) return { status: "error", message: "There is no such step." };
  const db = getDb();
  switch (step) {
    case "claude": {
      if (!getTokenStore().get()) return { status: "error", message: "Save a token first." };
      if (!isClaudeTokenTested(db)) return { status: "error", message: "Test the token first: the step is done once Claude answers." };
      const check = await checkClaudeCode();
      if (!check.ok) return { status: "error", message: check.error.message };
      break;
    }
    case "review":
      if (!getMasterProfile(db)) return { status: "error", message: "Save your master profile first: it needs at least your name and contact details." };
      break;
    case "targets":
      if (!isSearchPreferencesComplete(getSearchPreferences(db))) return { status: "error", message: "Save at least one target role and one location target first." };
      break;
    case "cv":
      return { status: "error", message: "Use Finish on this step." };
    case "import":
    case "interview":
      break;
  }
  markStepDone(db, step);
  leave(step, standalone);
}

// --- Step 2: Import -----------------------------------------------------------------------------------------------

/** Skip the import: straight to the review, with no run. Opened on its own, back to Settings. */
export async function skipImportAction(standalone: boolean): Promise<never> {
  const db = getDb();
  markStepDone(db, "import");
  markStepDone(db, "interview");
  redirect(standalone ? "/settings" : stepHref("review"));
}

/**
 * Read the uploaded file and the pasted text into one text, and start a setup extraction run over it. The file is read
 * here, in code, and only its text is kept. A scanned PDF (no text) starts no run.
 */
export async function importCvAction(standalone: boolean, formData: FormData): Promise<StepError | { status: "claude-code"; error: ClaudeCodeError }> {
  const file = formData.get("file");
  const pasted = String(formData.get("text") ?? "");
  let fileText: string | undefined;
  if (file instanceof File && file.size > 0) {
    const read = await readCvText({ bytes: new Uint8Array(await file.arrayBuffer()), name: file.name });
    if (!read.ok) return { status: "error", message: describeReadError(read.error) };
    fileText = read.text;
  }
  const text = joinImportedText(fileText, pasted);
  if (!text) return { status: "error", message: "Upload a PDF or DOCX file, paste text, or skip this step." };
  if (text.length > MAX_IMPORT_TEXT_CHARS) return { status: "error", message: "There is too much text to import. Paste the part you want in your profile." };

  const db = getDb();
  const started = await startSetupExtraction(db, text);
  if (started.status === "claude-code") return started;
  markStepDone(db, "import");
  refresh();
  redirect(stepHref("interview", standalone));
}

// --- Step 6: CV settings ------------------------------------------------------------------------------------------

/** Make the first default CV version from the master profile, if there is none (the CV settings step calls it on a visit). */
export async function ensureDefaultCvVersionAction(): Promise<StepError | { status: "done"; created: boolean }> {
  const db = getDb();
  if (!getMasterProfile(db)) return { status: "error", message: "There is no master profile to make a CV version from. Go back to the review step." };
  const { created } = ensureDefaultCvVersion(db);
  if (created) refresh();
  return { status: "done", created };
}

/** Save the page limit and make sure there is a default CV version; the Finish button of the last step. */
export async function finishSetupAction(pageLimit: number, standalone: boolean): Promise<StepError> {
  const db = getDb();
  try {
    setPageLimit(db, pageLimit);
  } catch (error) {
    if (error instanceof PageLimitValidationError) return { status: "error", message: error.message };
    throw error;
  }
  if (!getMasterProfile(db)) return { status: "error", message: "There is no master profile to make a CV version from. Go back to the review step." };
  ensureDefaultCvVersion(db);
  markStepDone(db, "cv");
  if (standalone) redirect("/settings");
  finishSetup(db);
  redirect("/");
}

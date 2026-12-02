"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { ApplicationValidationError, todayIsoDate } from "@/applications/applications";
import { getDb } from "@/db/client";
import { CvVersionNotFoundError } from "@/cv/manage-versions";
import type { ClaudeCodeError } from "@/agent/claude-code-check";
import { saveSearchPreferences, SearchPreferencesValidationError, type SearchPreferencesField, type SearchPreferencesIssue } from "@/leads/preferences";
import { fetchJobDescription } from "@/leads/job-description";
import { LEAD_SEARCH_KIND } from "@/leads/runs";
import { queuePositions } from "@/runs/queue";
import { requestRunOfKind } from "@/runs/runner";
import { listRunsWithStatus } from "@/runs/store";
import { convertLead, dismissLead, LeadNotFoundError } from "@/leads/triage";
import { readFormValues, toPreferences, type PreferencesFormValues } from "./preferences-form";

/** Errors on location target cards: by position, then by field of the card. */
export type TargetErrors = Record<number, Record<string, string>>;

/** The issues that name a location target, as errors on its card; the first issue for a field of a card wins. */
function targetErrorsOf(issues: SearchPreferencesIssue[]): TargetErrors {
  const errors: TargetErrors = {};
  for (const { index, subfield, message } of issues) {
    if (index === undefined) continue;
    const card = (errors[index] ??= {});
    card[subfield ?? "kind"] ??= message;
  }
  return errors;
}

/** The preferences form's result; on error it carries what was typed, so the form can show it again. */
export type PreferencesFormState =
  | { status: "idle" }
  | { status: "saved" }
  | {
      status: "error";
      message: string;
      fieldErrors: Partial<Record<SearchPreferencesField, string>>;
      /** Errors on the location target cards, by the card's position, then by the part of it at fault (see `SearchPreferencesIssue`). */
      targetErrors: TargetErrors;
      submitted: PreferencesFormValues;
    };

/** Save the leads search preferences. Invalid fields come back as `fieldErrors`; nothing is saved. */
export async function savePreferencesAction(_previous: PreferencesFormState, formData: FormData): Promise<PreferencesFormState> {
  const submitted = readFormValues(formData);
  try {
    saveSearchPreferences(getDb(), toPreferences(submitted));
  } catch (error) {
    if (error instanceof SearchPreferencesValidationError) {
      const fieldErrors = Object.fromEntries(error.issues.filter((issue) => issue.index === undefined).map((issue) => [issue.field, issue.message]));
      return { status: "error", message: "Fix the highlighted fields.", fieldErrors, targetErrors: targetErrorsOf(error.issues), submitted };
    }
    if (error instanceof CvVersionNotFoundError) {
      return { status: "error", message: error.message, fieldErrors: { baseCvVersionId: "Pick an existing CV version." }, targetErrors: {}, submitted };
    }
    throw error;
  }
  refresh();
  return { status: "saved" };
}

/** Whether a search started now, was queued behind other runs (at `position` in the queue), or why it did not. */
export type StartLeadsRunResult =
  | { status: "started" }
  | { status: "queued"; position: number }
  /** Claude Code is missing or too old; no run was created. */
  | { status: "claude-code"; error: ClaudeCodeError };

/**
 * Start a leads search. The agent runs in the server process, so this returns at once; the leads page shows the run
 * and follows its events. When a lead search is already active, or two runs are, the new one is queued and starts when a slot frees.
 */
export async function startLeadsRunAction(): Promise<StartLeadsRunResult> {
  const requested = await requestRunOfKind(LEAD_SEARCH_KIND);
  if (!requested.ok) return { status: "claude-code", error: requested.error };
  const { run } = requested;
  refresh();
  if (run.status !== "queued") return { status: "started" };
  return { status: "queued", position: queuePositions(listRunsWithStatus(getDb(), "queued")).get(run.id) ?? 1 };
}

/** Whether a lead action went through, or why not. */
export type LeadActionResult = { status: "done" } | { status: "error"; message: string };

const leadGone = (error: LeadNotFoundError): LeadActionResult => ({ status: "error", message: `${error.message}; refresh the page.` });

/** Dismiss a lead: hidden from the leads page and from later searches. */
export async function dismissLeadAction(leadId: number): Promise<LeadActionResult> {
  try {
    dismissLead(getDb(), leadId);
  } catch (error) {
    if (error instanceof LeadNotFoundError) return leadGone(error);
    throw error;
  }
  refresh();
  return { status: "done" };
}

/**
 * Turn a lead into a draft application, reading the job description from its posting, then open the application.
 * When the posting cannot be read, the application page asks for the job description to be pasted in.
 */
export async function convertLeadAction(leadId: number): Promise<LeadActionResult> {
  let converted;
  try {
    converted = await convertLead(getDb(), leadId, { fetchJobDescription, today: todayIsoDate() });
  } catch (error) {
    if (error instanceof LeadNotFoundError) return leadGone(error);
    if (error instanceof ApplicationValidationError || error instanceof CvVersionNotFoundError) {
      return { status: "error", message: `Could not make an application from this lead: ${error.message}` };
    }
    throw error;
  }
  const missing = converted.created && !converted.jobDescriptionFetched;
  redirect(`/applications/${converted.application.id}${missing ? "?jd=missing" : ""}`);
}

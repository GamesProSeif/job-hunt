"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { CvVersionNotFoundError } from "@/cv/manage-versions";
import {
  ApplicationNotFoundError,
  ApplicationValidationError,
  createApplication,
  setApplicationArchived,
  updateApplication,
  type ApplicationField,
  type ApplicationInput,
} from "@/applications/applications";
import { CoverLetterValidationError, saveCoverLetter } from "@/cover-letters/cover-letters";
import type { CoverLetterInput, CoverLetterIssue } from "@/cover-letters/schema";

/** The application form's fields as typed; `cvVersionId` is "" for no CV version. */
export type ApplicationFormValues = Record<ApplicationField, string>;

/** The application form's result; on error it carries what was typed, so the form can show it again. */
export type ApplicationFormState =
  | { status: "idle" }
  | {
      status: "error";
      message: string;
      fieldErrors: Partial<Record<ApplicationField, string>>;
      submitted: ApplicationFormValues;
    };

function formValues(formData: FormData): ApplicationFormValues {
  const field = (name: ApplicationField) => String(formData.get(name) ?? "");
  return {
    company: field("company"),
    position: field("position"),
    postingUrl: field("postingUrl"),
    channel: field("channel"),
    appliedOn: field("appliedOn"),
    jobDescription: field("jobDescription"),
    cvVersionId: field("cvVersionId"),
  };
}

function toInput(values: ApplicationFormValues): ApplicationInput {
  return { ...values, cvVersionId: values.cvVersionId === "" ? null : Number(values.cvVersionId) };
}

/**
 * Record a new application, or replace the fields of the one named by the form's `id`, then open it.
 * Invalid fields come back as `fieldErrors`; nothing is saved.
 */
export async function saveApplicationAction(_previous: ApplicationFormState, formData: FormData): Promise<ApplicationFormState> {
  const submitted = formValues(formData);
  const id = formData.get("id") ? Number(formData.get("id")) : undefined;
  let savedId: number;
  try {
    const db = getDb();
    savedId = id === undefined ? createApplication(db, toInput(submitted)).id : updateApplication(db, id, toInput(submitted)).id;
  } catch (error) {
    if (error instanceof ApplicationValidationError) {
      const fieldErrors = Object.fromEntries(error.issues.map((issue) => [issue.field, issue.message]));
      return { status: "error", message: "Fix the highlighted fields.", fieldErrors, submitted };
    }
    if (error instanceof CvVersionNotFoundError) {
      return { status: "error", message: error.message, fieldErrors: { cvVersionId: "Pick an existing CV version." }, submitted };
    }
    if (error instanceof ApplicationNotFoundError) redirect("/applications");
    throw error;
  }
  redirect(`/applications/${savedId}`);
}

/** The cover letter editor's save result: `invalid` names each field the schema rejected. */
export type SaveCoverLetterResult =
  | { status: "saved" }
  | { status: "invalid"; issues: CoverLetterIssue[] }
  | { status: "error"; message: string };

/** Save the cover letter of application `applicationId`, validated against the same schema as the CLI. */
export async function saveCoverLetterAction(applicationId: number, letter: CoverLetterInput): Promise<SaveCoverLetterResult> {
  try {
    saveCoverLetter(getDb(), applicationId, letter);
  } catch (error) {
    if (error instanceof CoverLetterValidationError) return { status: "invalid", issues: error.issues };
    if (error instanceof ApplicationNotFoundError) return { status: "error", message: error.message };
    throw error;
  }
  refresh();
  return { status: "saved" };
}

/** Archive the application (clearing it out of the list) or, with `archived` false, bring it back. */
export async function setApplicationArchivedAction(applicationId: number, archived: boolean): Promise<{ error?: string }> {
  try {
    setApplicationArchived(getDb(), applicationId, archived);
  } catch (error) {
    if (error instanceof ApplicationNotFoundError) return { error: `${error.message}; it may have been removed.` };
    throw error;
  }
  refresh();
  return {};
}

"use server";

import { refresh } from "next/cache";
import { getDb } from "@/db/client";
import {
  ApplicationNotFoundError,
  ApplicationValidationError,
  NotADraftError,
  submitApplication,
} from "@/applications/applications";
import {
  FollowUpValidationError,
  recordStatusChange,
  removeStatusChange,
  setApplicationNotes,
  setFollowUp,
  StatusChangeNotFoundError,
  StatusChangeRemovalError,
  StatusChangeValidationError,
  type StatusChangeField,
} from "@/applications/pipeline";
import type { ApplicationStatus } from "@/applications/status";

/** A pipeline form's result; on error it carries what was typed, so the form can show it again. */
export type PipelineFormState<Values> =
  | { status: "idle" }
  | { status: "saved" }
  | { status: "error"; message: string; fieldErrors: Partial<Record<keyof Values, string>>; submitted: Values };

export type StatusChangeFormValues = Record<StatusChangeField, string>;
export type FollowUpFormValues = { followUpOn: string };
export type NotesFormValues = { notes: string };
export type SubmitDraftFormValues = { appliedOn: string };

function formApplicationId(formData: FormData): number {
  return Number(formData.get("id"));
}

const notFound = <Values,>(error: ApplicationNotFoundError, submitted: Values): PipelineFormState<Values> => ({
  status: "error",
  message: `${error.message}; it may have been removed.`,
  fieldErrors: {},
  submitted,
});

/** Record that the application named by the form's `id` moved to `status` on `changedOn`, with an optional `note`. */
export async function recordStatusChangeAction(
  _previous: PipelineFormState<StatusChangeFormValues>,
  formData: FormData,
): Promise<PipelineFormState<StatusChangeFormValues>> {
  const submitted: StatusChangeFormValues = {
    status: String(formData.get("status") ?? ""),
    changedOn: String(formData.get("changedOn") ?? ""),
    note: String(formData.get("note") ?? ""),
  };
  try {
    recordStatusChange(getDb(), formApplicationId(formData), {
      ...submitted,
      status: submitted.status as ApplicationStatus, // unchecked: recordStatusChange validates it
    });
  } catch (error) {
    if (error instanceof StatusChangeValidationError) {
      const fieldErrors = Object.fromEntries(error.issues.map((issue) => [issue.field, issue.message]));
      return { status: "error", message: "Fix the highlighted fields.", fieldErrors, submitted };
    }
    if (error instanceof ApplicationNotFoundError) return notFound(error, submitted);
    throw error;
  }
  refresh();
  return { status: "saved" };
}

export type RemoveStatusChangeState = { status: "idle" } | { status: "error"; message: string };

/** Remove the status change named by the form's `changeId` from the application named by its `id`. */
export async function removeStatusChangeAction(_previous: RemoveStatusChangeState, formData: FormData): Promise<RemoveStatusChangeState> {
  try {
    removeStatusChange(getDb(), formApplicationId(formData), Number(formData.get("changeId")));
  } catch (error) {
    if (error instanceof StatusChangeRemovalError) return { status: "error", message: error.message };
    if (error instanceof StatusChangeNotFoundError || error instanceof ApplicationNotFoundError) {
      return { status: "error", message: `${error.message}; it may have been removed already.` };
    }
    throw error;
  }
  refresh();
  return { status: "idle" };
}

/** Set the follow-up date of the application named by the form's `id`; a blank date, or the form's clear button, clears it. */
export async function setFollowUpAction(
  _previous: PipelineFormState<FollowUpFormValues>,
  formData: FormData,
): Promise<PipelineFormState<FollowUpFormValues>> {
  const submitted: FollowUpFormValues = { followUpOn: String(formData.get("followUpOn") ?? "") };
  const clear = formData.get("intent") === "clear" || submitted.followUpOn.trim() === "";
  try {
    setFollowUp(getDb(), formApplicationId(formData), clear ? null : submitted.followUpOn);
  } catch (error) {
    if (error instanceof FollowUpValidationError) {
      return { status: "error", message: error.message, fieldErrors: { followUpOn: error.message }, submitted };
    }
    if (error instanceof ApplicationNotFoundError) return notFound(error, submitted);
    throw error;
  }
  refresh();
  return { status: "saved" };
}

/** Replace the notes of the application named by the form's `id`. */
export async function saveNotesAction(
  _previous: PipelineFormState<NotesFormValues>,
  formData: FormData,
): Promise<PipelineFormState<NotesFormValues>> {
  const submitted: NotesFormValues = { notes: String(formData.get("notes") ?? "") };
  try {
    setApplicationNotes(getDb(), formApplicationId(formData), submitted.notes);
  } catch (error) {
    if (error instanceof ApplicationNotFoundError) return notFound(error, submitted);
    throw error;
  }
  refresh();
  return { status: "saved" };
}

/** Mark the draft named by the form's `id` as sent on `appliedOn`, locking its CV version. */
export async function submitDraftAction(
  _previous: PipelineFormState<SubmitDraftFormValues>,
  formData: FormData,
): Promise<PipelineFormState<SubmitDraftFormValues>> {
  const submitted: SubmitDraftFormValues = { appliedOn: String(formData.get("appliedOn") ?? "") };
  try {
    submitApplication(getDb(), formApplicationId(formData), submitted.appliedOn);
  } catch (error) {
    if (error instanceof ApplicationValidationError) {
      const fieldErrors = Object.fromEntries(error.issues.map((issue) => [issue.field, issue.message]));
      return { status: "error", message: "Fix the highlighted fields.", fieldErrors, submitted };
    }
    if (error instanceof NotADraftError) return { status: "error", message: `${error.message}.`, fieldErrors: {}, submitted };
    if (error instanceof ApplicationNotFoundError) return notFound(error, submitted);
    throw error;
  }
  refresh();
  return { status: "saved" };
}

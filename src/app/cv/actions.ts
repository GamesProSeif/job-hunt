"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import {
  CvVersionDetailsError,
  CvVersionInUseError,
  CvVersionNotFoundError,
  duplicateCvVersion,
  updateCvVersionContent,
  updateCvVersionDetails,
  type CvVersionDetails,
} from "@/cv/manage-versions";
import type { CvInput, CvIssue } from "@/cv/schema";
import { CvValidationError } from "@/cv/versions";

/** The details form's result; on error it carries the submitted values so the form can show them again. */
export type DetailsFormState =
  | { status: "idle" }
  | { status: "saved" }
  | { status: "error"; message: string; submitted: CvVersionDetails };

function formVersionId(formData: FormData): number {
  return Number(formData.get("id"));
}

/** Duplicate the version named by the form's `id`, then open the copy so it can be renamed. */
export async function duplicateCvVersionAction(formData: FormData): Promise<void> {
  let copyId: number;
  try {
    copyId = duplicateCvVersion(getDb(), formVersionId(formData)).id;
  } catch (error) {
    if (error instanceof CvVersionNotFoundError) redirect("/cv");
    throw error;
  }
  redirect(`/cv/${copyId}`);
}

/** Save the `name` and `targetRole` fields onto the version named by the form's `id`. */
export async function updateCvVersionDetailsAction(_previous: DetailsFormState, formData: FormData): Promise<DetailsFormState> {
  const submitted: CvVersionDetails = {
    name: String(formData.get("name") ?? ""),
    targetRole: String(formData.get("targetRole") ?? ""),
  };
  try {
    updateCvVersionDetails(getDb(), formVersionId(formData), submitted);
  } catch (error) {
    if (error instanceof CvVersionDetailsError || error instanceof CvVersionInUseError || error instanceof CvVersionNotFoundError) {
      return { status: "error", message: error.message, submitted };
    }
    throw error;
  }
  refresh();
  return { status: "saved" };
}

/** The CV editor's save result: `invalid` names each field the schema rejected. */
export type SaveCvResult = { status: "saved" } | { status: "invalid"; issues: CvIssue[] } | { status: "error"; message: string };

/** Replace the CV of version `id` with `cv`, validated against the same schema as the CLI. */
export async function saveCvAction(id: number, cv: CvInput): Promise<SaveCvResult> {
  try {
    updateCvVersionContent(getDb(), id, cv);
  } catch (error) {
    if (error instanceof CvValidationError) return { status: "invalid", issues: error.issues };
    if (error instanceof CvVersionInUseError || error instanceof CvVersionNotFoundError) {
      return { status: "error", message: error.message };
    }
    throw error;
  }
  refresh();
  return { status: "saved" };
}

"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { createCvVersionFromMasterProfile, NoMasterProfileError, setMasterProfile } from "@/cv/master-profile";
import type { CvInput } from "@/cv/schema";
import { CvValidationError } from "@/cv/versions";
import type { SaveCvResult } from "@/app/cv/actions";

/** Store the master profile, validated against the same schema as a CV version. */
export async function saveMasterProfileAction(cv: CvInput): Promise<SaveCvResult> {
  try {
    setMasterProfile(getDb(), cv);
  } catch (error) {
    if (error instanceof CvValidationError) return { status: "invalid", issues: error.issues };
    throw error;
  }
  refresh();
  return { status: "saved" };
}

/** Copy the master profile into a new CV version, then open it so it can be renamed and cut down. */
export async function createCvVersionFromMasterProfileAction(): Promise<void> {
  let id: number;
  try {
    id = createCvVersionFromMasterProfile(getDb(), { name: "CV from master profile" }).id;
  } catch (error) {
    if (error instanceof NoMasterProfileError) redirect("/profile");
    throw error;
  }
  redirect(`/cv/${id}`);
}

"use server";

import { refresh } from "next/cache";
import { getDb } from "@/db/client";
import { setWeeklyTarget, WeeklyTargetValidationError } from "@/stats/weekly-target";

/** The weekly target form's result; on error it carries what was typed, so the form can show it again. */
export type WeeklyTargetFormState =
  | { status: "idle" }
  | { status: "saved" }
  | { status: "error"; message: string; submitted: string };

/** Set how many applications a week the user aims for, from the form's `weeklyTarget`. */
export async function setWeeklyTargetAction(_previous: WeeklyTargetFormState, formData: FormData): Promise<WeeklyTargetFormState> {
  const submitted = String(formData.get("weeklyTarget") ?? "").trim();
  try {
    // A blank field is NaN, which setWeeklyTarget refuses like any other non-number.
    setWeeklyTarget(getDb(), submitted === "" ? Number.NaN : Number(submitted));
  } catch (error) {
    if (error instanceof WeeklyTargetValidationError) return { status: "error", message: error.message, submitted };
    throw error;
  }
  refresh();
  return { status: "saved" };
}

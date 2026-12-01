"use server";

import { refresh } from "next/cache";
import { getDb } from "@/db/client";
import { PageLimitValidationError, setPageLimit } from "@/settings/page-limit";

/** The page limit form's result. */
export type PageLimitFormState = { status: "idle" } | { status: "saved" } | { status: "error"; message: string };

/** Set the most pages the user's CVs may run to, from the form's `pageLimit`. */
export async function setPageLimitAction(_previous: PageLimitFormState, formData: FormData): Promise<PageLimitFormState> {
  try {
    // Anything but "1" or "2" (a blank or tampered field) reaches setPageLimit as a number it refuses.
    setPageLimit(getDb(), Number(formData.get("pageLimit")));
  } catch (error) {
    if (error instanceof PageLimitValidationError) return { status: "error", message: error.message };
    throw error;
  }
  refresh();
  return { status: "saved" };
}

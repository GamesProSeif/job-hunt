"use server";

import { refresh } from "next/cache";
import { getDb } from "@/db/client";
import { setTaskModel, TASKS, TaskModelValidationError } from "@/agent/task-models";
import { PageLimitValidationError, setPageLimit } from "@/settings/page-limit";

/** The task models form's result. */
export type TaskModelsFormState = { status: "idle" } | { status: "saved" } | { status: "error"; message: string };

/** Set the model of every task from the form's fields, named by task id. Nothing is saved when one is invalid. */
export async function setTaskModelsAction(_previous: TaskModelsFormState, formData: FormData): Promise<TaskModelsFormState> {
  const db = getDb();
  try {
    db.transaction((tx) => {
      for (const { id } of TASKS) {
        const model = formData.get(id);
        if (typeof model === "string") setTaskModel(tx, id, model);
      }
    });
  } catch (error) {
    if (error instanceof TaskModelValidationError) return { status: "error", message: error.message };
    throw error;
  }
  refresh();
  return { status: "saved" };
}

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

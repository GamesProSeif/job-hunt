"use server";

import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { redirect } from "next/navigation";
import { importData, InvalidArchiveError, NewerArchiveError, readArchive, RunsActiveError, type ArchivePreview } from "@/db/archive";
import { getDb } from "@/db/client";
import { appPaths } from "@/platform/paths";
import { logInfo } from "@/platform/log";

/** Where an uploaded archive waits for the user to confirm the import: one at a time. */
const pendingImportsDir = () => path.join(appPaths().tmpDir, "imports");
const pendingImport = (id: string) => path.join(pendingImportsDir(), `${id}.zip`);
const clearPendingImports = () => fs.rmSync(pendingImportsDir(), { recursive: true, force: true });

/** The import form's result: what the chosen archive holds, waiting for the user to confirm, or why it was refused. */
export type ImportFormState = { status: "idle" } | { status: "preview"; id: string; preview: ArchivePreview } | { status: "error"; message: string };

function refusal(error: unknown): ImportFormState {
  if (error instanceof InvalidArchiveError || error instanceof NewerArchiveError || error instanceof RunsActiveError) return { status: "error", message: error.message };
  throw error;
}

/** Read the archive in the form's `file` and show what it holds. Nothing is replaced until `confirmImportAction`. */
export async function previewImportAction(_previous: ImportFormState, formData: FormData): Promise<ImportFormState> {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { status: "error", message: "Choose a Job Hunt data export (a .zip file)." };
  const archive = new Uint8Array(await file.arrayBuffer());
  let preview: ArchivePreview;
  try {
    preview = await readArchive(archive, appPaths());
  } catch (error) {
    return refusal(error);
  }
  const id = randomUUID();
  clearPendingImports();
  fs.mkdirSync(pendingImportsDir(), { recursive: true });
  fs.writeFileSync(pendingImport(id), archive);
  return { status: "preview", id, preview };
}

/** Forget the archive waiting to be imported. */
export async function cancelImportAction(): Promise<ImportFormState> {
  clearPendingImports();
  return { status: "idle" };
}

/**
 * Replace all the app's data with the archive the user confirmed. Refused while an agent run is queued, running or
 * waiting, since it works on the data being replaced. On success the app starts over from the home page.
 */
export async function confirmImportAction(id: string): Promise<ImportFormState> {
  if (!/^[0-9a-f-]{36}$/.test(id) || !fs.existsSync(pendingImport(id))) return { status: "error", message: "Choose the file to import again." };
  try {
    await importData(getDb(), new Uint8Array(fs.readFileSync(pendingImport(id))), appPaths());
  } catch (error) {
    return refusal(error);
  } finally {
    clearPendingImports();
  }
  logInfo("Imported a data export; the app's data was replaced.");
  redirect("/");
}

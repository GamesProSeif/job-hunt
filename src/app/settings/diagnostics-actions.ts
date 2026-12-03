"use server";

import { getTokenStore } from "@/agent/token-store";
import { getDb } from "@/db/client";
import { collectDiagnostics } from "@/diagnostics/diagnostics";
import { appVersion } from "@/platform/app-version";
import { appPaths } from "@/platform/paths";
import { platformServices } from "@/platform/services";

/** Copy diagnostics: the redacted text for the clipboard. */
export async function diagnosticsAction(): Promise<string> {
  return collectDiagnostics({ db: getDb(), logsDir: appPaths().logsDir, appVersion: appVersion(), token: getTokenStore().get() });
}

/** Open the logs folder in the system's file manager; without one (in a browser, in development), its path to show. */
export async function openLogsFolderAction(): Promise<{ opened: true } | { opened: false; path: string }> {
  const { logsDir } = appPaths();
  const { openFolder } = platformServices();
  if (!openFolder) return { opened: false, path: logsDir };
  try {
    await openFolder(logsDir);
    return { opened: true };
  } catch (error) {
    console.error("Could not open the logs folder", error);
    return { opened: false, path: logsDir };
  }
}

import os from "node:os";
import { checkClaudeCode, type ClaudeCodeCheck } from "@/agent/claude-code-check";
import { getMasterProfile } from "@/cv/master-profile";
import { listCvVersions, getCvVersion } from "@/cv/versions";
import type { Db } from "@/db/client";
import { recentErrors } from "@/platform/log";
import { personalDetailsOf, redact } from "./redact";

/** How many of the latest errors in the log go into the diagnostics. */
const RECENT_ERRORS = 20;

/** An error's first line is kept to this many characters. */
const MAX_FIRST_LINE = 300;
/** At most this many stack frames are kept per error. */
const MAX_FRAMES = 8;

/**
 * An error's first line, shortened, and its stack frames: the lines after the first can hold anything the error was
 * logged with (a CV, a job description), so they are left out.
 */
function outline(entry: string): string {
  const [first, ...rest] = entry.split("\n");
  const line = first.length > MAX_FIRST_LINE ? `${first.slice(0, MAX_FIRST_LINE)}…` : first;
  return [line, ...rest.filter((frame) => /^\s+at /.test(frame)).slice(0, MAX_FRAMES)].join("\n");
}

function claudeCodeLine(check: ClaudeCodeCheck): string {
  if (check.ok) return `Claude Code ${check.version}`;
  return check.error.kind === "outdated" ? `Claude Code ${check.error.found} (too old)` : "Claude Code: not found";
}

/**
 * The text Copy diagnostics puts on the clipboard, for the user to send when asking for help: the app and Claude Code
 * versions, the OS, and the latest errors in the log. Redacted: the names, contact details and links in the master
 * profile and every CV version, the Claude token, and whatever looks like an email, phone number, URL or token are
 * removed. Built on this machine; nothing is sent anywhere.
 */
export async function collectDiagnostics({
  db,
  logsDir,
  appVersion,
  token,
  checkClaude = checkClaudeCode,
}: {
  db: Db;
  logsDir: string;
  appVersion: string;
  /** The user's Claude token, if they have saved one. */
  token?: string;
  checkClaude?: () => Promise<ClaudeCodeCheck>;
}): Promise<string> {
  const profile = getMasterProfile(db);
  const versions = listCvVersions(db).flatMap(({ id }) => getCvVersion(db, id)?.cv ?? []);
  const personal = [...personalDetailsOf([...(profile ? [profile] : []), ...versions]), ...(token ? [token] : [])];
  const errors = recentErrors(logsDir, RECENT_ERRORS);

  const text = [
    `Job Hunt ${appVersion}`,
    claudeCodeLine(await checkClaude()),
    `${os.type()} ${os.release()} (${os.arch()})`,
    "",
    errors.length ? `Recent errors (${errors.length}):` : "No recent errors.",
    ...errors.map(outline),
  ].join("\n");
  return redact(text, personal);
}

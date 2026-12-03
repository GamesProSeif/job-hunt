import fs from "node:fs";
import path from "node:path";
import { format } from "node:util";

/**
 * The app's log file, in the logs folder: errors (everything written to `console.error`, and the app's own), and
 * agent runs starting and ending. Kept on this machine only; nothing is ever sent anywhere. Read back, redacted, by
 * Copy diagnostics.
 */

export type LogLevel = "info" | "warn" | "error";

export type LogFile = { write(level: LogLevel, args: readonly unknown[]): void };

const FILE = "app.log";
const OLDER_FILE = "app.1.log";
/** Each of the two files stays under this, so the log takes at most twice it. */
const MAX_BYTES = 1024 * 1024;
/** A longer entry (a CV dumped into an error, say) is cut to this many characters. */
const MAX_ENTRY_CHARS = 8_000;
const ENTRY_START = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z (INFO|WARN|ERROR) /;

/**
 * Appends entries to `app.log` in `dir`. Once the next entry would take it past `maxBytes`, it becomes `app.1.log`
 * (replacing the older one) and a new `app.log` is started. Writing never throws: a log that cannot be written is
 * not worth failing what was being logged.
 */
export function createLogFile({ dir, maxBytes = MAX_BYTES, now = () => new Date() }: { dir: string; maxBytes?: number; now?: () => Date }): LogFile {
  const file = path.join(dir, FILE);
  let size: number | undefined;

  return {
    write(level, args) {
      try {
        let text = format(...args);
        if (text.length > MAX_ENTRY_CHARS) text = `${text.slice(0, MAX_ENTRY_CHARS)} …(cut)`;
        const entry = `${now().toISOString()} ${level.toUpperCase()} ${text}\n`;
        const bytes = Buffer.byteLength(entry);
        if (size === undefined) {
          fs.mkdirSync(dir, { recursive: true });
          size = fs.existsSync(file) ? fs.statSync(file).size : 0;
        }
        if (size > 0 && size + bytes > maxBytes) {
          fs.renameSync(file, path.join(dir, OLDER_FILE));
          size = 0;
        }
        fs.appendFileSync(file, entry);
        size += bytes;
      } catch {
        // See above: nothing to do about it.
      }
    },
  };
}

/** The entries in `file`, oldest first: each starts with its time and level, and runs on over the lines that follow. */
function entriesIn(file: string): string[] {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return [];
  }
  const entries: string[] = [];
  for (const line of text.split("\n")) {
    if (ENTRY_START.test(line) || entries.length === 0) entries.push(line);
    else entries[entries.length - 1] += `\n${line}`;
  }
  return entries.map((entry) => entry.trimEnd()).filter(Boolean);
}

/** The last `limit` errors logged in `dir`, oldest first. */
export function recentErrors(dir: string, limit: number): string[] {
  const entries = [...entriesIn(path.join(dir, OLDER_FILE)), ...entriesIn(path.join(dir, FILE))];
  return entries.filter((entry) => ENTRY_START.exec(entry)?.[1] === "ERROR").slice(-limit);
}

type ConsoleMethod = (...args: unknown[]) => void;
/** The console levels the log file keeps from everything in the process. */
type CapturedLevel = "warn" | "error";
const CAPTURED: CapturedLevel[] = ["warn", "error"];
/**
 * The process's log, once `startLogging` ran: on `globalThis`, since the Electron shell and the Next server are bundled
 * separately but share the process, and whichever starts first sets it up for both.
 */
type Logging = { file: LogFile; original: Record<CapturedLevel, ConsoleMethod> };
const globalForLog = globalThis as unknown as { jobHuntLogging?: Logging };

/**
 * Start writing the log in `dir`: every warning and error written to the console also goes to the file, so those
 * Next.js and libraries print are kept too. Only the first call in a process does anything.
 */
export function startLogging(dir: string): void {
  if (globalForLog.jobHuntLogging) return;
  const file = createLogFile({ dir });
  const original = Object.fromEntries(CAPTURED.map((level) => [level, console[level].bind(console)])) as Record<CapturedLevel, ConsoleMethod>;
  globalForLog.jobHuntLogging = { file, original };
  for (const level of CAPTURED) {
    console[level] = (...args: unknown[]) => {
      file.write(level, args);
      original[level](...args);
    };
  }
}

/**
 * Log something that is not a problem (an agent run starting or ending, the app starting) to the console, and to the
 * log file once `startLogging` ran. Plain `console.info` and `console.log` are not kept, so the file holds what helps
 * with a problem and its cap is not spent on request lines.
 */
export function logInfo(...args: unknown[]): void {
  globalForLog.jobHuntLogging?.file.write("info", args);
  console.info(...args);
}

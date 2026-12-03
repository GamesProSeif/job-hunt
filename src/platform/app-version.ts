import fs from "node:fs";
import path from "node:path";

/**
 * The app's version: what the Electron shell sets in `JOB_HUNT_APP_VERSION` (its own version), else the version in
 * package.json, as yarn passes it or read from the working copy in development.
 */
export function appVersion(env: Record<string, string | undefined> = process.env, cwd: string = process.cwd()): string {
  if (env.JOB_HUNT_APP_VERSION) return env.JOB_HUNT_APP_VERSION;
  if (env.npm_package_version) return env.npm_package_version;
  try {
    return (JSON.parse(fs.readFileSync(path.join(cwd, "package.json"), "utf8")) as { version?: string }).version ?? "unknown";
  } catch {
    return "unknown";
  }
}

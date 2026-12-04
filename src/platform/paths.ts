import path from "node:path";

export type AppPaths = {
  /** The user's data: the database, generated files and logs. */
  dataDir: string;
  databaseFile: string;
  logsDir: string;
  /** Generated files that are thrown away after use (documents being printed). */
  tmpDir: string;
  /** The working folder of the Claude Code processes agent runs start: theirs alone, and never the app's install folder. */
  agentDir: string;
  /** The SQL migrations, shipped with the app. */
  migrationsDir: string;
  /** Carlito's woff2 files, shipped with the app and inlined into every rendered CV and letter. */
  fontsDir: string;
};

/**
 * Where the app keeps and finds its files. In development everything is under the working copy (`data/`, `drizzle/`).
 * The Electron shell sets `JOB_HUNT_DATA_DIR` to its per-user app-data folder and `JOB_HUNT_APP_DIR` to the packaged
 * server's folder in the app's resources. `DATABASE_PATH` still overrides the database alone.
 */
export function appPaths(env: Record<string, string | undefined> = process.env, cwd: string = process.cwd()): AppPaths {
  const dataDir = env.JOB_HUNT_DATA_DIR || path.join(cwd, "data");
  const appDir = env.JOB_HUNT_APP_DIR || cwd;
  return {
    dataDir,
    databaseFile: env.DATABASE_PATH || path.join(dataDir, "job-hunt.db"),
    logsDir: path.join(dataDir, "logs"),
    tmpDir: path.join(dataDir, "tmp"),
    agentDir: path.join(dataDir, "agent"),
    migrationsDir: path.join(appDir, "drizzle"),
    fontsDir: path.join(appDir, "node_modules", "@fontsource", "carlito", "files"),
  };
}

import path from "node:path";
import { describe, expect, it } from "vitest";
import { appPaths } from "./paths";

const repo = path.resolve("/work/job-hunt");

describe("the app's paths", () => {
  it("keeps everything under the working copy in development", () => {
    expect(appPaths({}, repo)).toEqual({
      dataDir: path.join(repo, "data"),
      databaseFile: path.join(repo, "data", "job-hunt.db"),
      logsDir: path.join(repo, "data", "logs"),
      tmpDir: path.join(repo, "data", "tmp"),
      agentDir: path.join(repo, "data", "agent"),
      migrationsDir: path.join(repo, "drizzle"),
      fontsDir: path.join(repo, "node_modules", "@fontsource", "carlito", "files"),
    });
  });

  it("still takes the database from DATABASE_PATH", () => {
    expect(appPaths({ DATABASE_PATH: "/elsewhere/test.db" }, repo).databaseFile).toBe("/elsewhere/test.db");
  });

  it("puts data in the app-data folder and reads migrations and fonts from the app's resources when packaged", () => {
    const appData = path.resolve("/Users/me/AppData/Roaming/Job Hunt");
    const resources = path.resolve("/Program Files/Job Hunt/resources/server");
    const paths = appPaths({ JOB_HUNT_DATA_DIR: appData, JOB_HUNT_APP_DIR: resources }, path.resolve("/somewhere/else"));

    expect(paths).toEqual({
      dataDir: appData,
      databaseFile: path.join(appData, "job-hunt.db"),
      logsDir: path.join(appData, "logs"),
      tmpDir: path.join(appData, "tmp"),
      agentDir: path.join(appData, "agent"),
      migrationsDir: path.join(resources, "drizzle"),
      fontsDir: path.join(resources, "node_modules", "@fontsource", "carlito", "files"),
    });
  });
});

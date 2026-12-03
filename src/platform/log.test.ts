import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLogFile, recentErrors } from "./log";

let dir: string;
beforeEach(() => void (dir = fs.mkdtempSync(path.join(os.tmpdir(), "job-hunt-log-"))));
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const totalSize = () => fs.readdirSync(dir).reduce((sum, name) => sum + fs.statSync(path.join(dir, name)).size, 0);

describe("the log file", () => {
  it("writes each entry with its time and level, errors with their stack", () => {
    const log = createLogFile({ dir, now: () => new Date("2026-12-04T10:00:00Z") });

    log.write("info", ["Run 3 (tailoring) started"]);
    log.write("error", ["Could not record an event of run 3:", new Error("disk full")]);

    const text = fs.readFileSync(path.join(dir, "app.log"), "utf8");
    expect(text).toMatch(/^2026-12-04T10:00:00.000Z INFO Run 3 \(tailoring\) started\n/);
    expect(text).toContain("2026-12-04T10:00:00.000Z ERROR Could not record an event of run 3: Error: disk full\n    at ");
  });

  it("does not grow without bound: past its cap it starts over, keeping one older file", () => {
    const log = createLogFile({ dir, maxBytes: 2_000 });

    for (let i = 0; i < 500; i++) log.write("error", [`Failure number ${i}`]);

    expect(fs.readdirSync(dir).sort()).toEqual(["app.1.log", "app.log"]);
    expect(totalSize()).toBeLessThanOrEqual(4_000);
    expect(fs.readFileSync(path.join(dir, "app.log"), "utf8")).toContain("Failure number 499");
  });

  it("gives the most recent errors, newest last, across the current and the older file", () => {
    const log = createLogFile({ dir, maxBytes: 300 });
    for (let i = 0; i < 12; i++) {
      log.write("info", [`Run ${i} started`]);
      log.write("error", [`Failure ${i}`]);
    }

    const errors = recentErrors(dir, 3);

    expect(errors).toHaveLength(3);
    expect(errors.map((entry) => entry.split(" ").slice(1).join(" "))).toEqual(["ERROR Failure 9", "ERROR Failure 10", "ERROR Failure 11"]);
  });

  it("has no recent errors before anything was logged", () => {
    expect(recentErrors(path.join(dir, "missing"), 5)).toEqual([]);
  });
});

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClaudeCodeCheck } from "@/agent/claude-code-check";
import { setMasterProfile } from "@/cv/master-profile";
import { sampleCv } from "@/cv/test-fixtures";
import { openDb, type Db } from "@/db/client";
import { createLogFile } from "@/platform/log";
import { collectDiagnostics } from "./diagnostics";

let dir: string;
let db: Db;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "job-hunt-diagnostics-"));
  db = openDb(":memory:");
  setMasterProfile(db, sampleCv);
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const TOKEN = "sk-ant-oat01-SecretSecretSecret";
const found: ClaudeCodeCheck = { ok: true, path: "C:\\claude.exe", version: "2.1.400" };

function diagnostics(checkClaude: () => Promise<ClaudeCodeCheck> = async () => found) {
  return collectDiagnostics({ db, logsDir: dir, appVersion: "1.4.0", token: TOKEN, checkClaude });
}

describe("Copy diagnostics", () => {
  it("holds the app version, the Claude Code version, the OS and the recent errors", async () => {
    const log = createLogFile({ dir });
    log.write("info", ["Run 3 (tailoring) started"]);
    log.write("error", ["Run 3 (tailoring) failed:", new Error("The model refused")]);

    const text = await diagnostics();

    expect(text).toContain("Job Hunt 1.4.0");
    expect(text).toContain("Claude Code 2.1.400");
    expect(text).toContain(os.release());
    expect(text).toContain("ERROR Run 3 (tailoring) failed: Error: The model refused");
    expect(text).not.toContain("started");
  });

  it("says when Claude Code is not found, or which old version was", async () => {
    const missing: ClaudeCodeCheck = { ok: false, error: { kind: "missing", message: "", installCommand: "" } };
    const outdated: ClaudeCodeCheck = { ok: false, error: { kind: "outdated", message: "", found: "2.0.1", minimum: "2.1.332" } };

    expect(await diagnostics(async () => missing)).toContain("Claude Code: not found");
    expect(await diagnostics(async () => outdated)).toContain("Claude Code 2.0.1 (too old)");
  });

  it("passes redaction: no name, email, phone or token from the user's CV or settings appears", async () => {
    const log = createLogFile({ dir });
    log.write("error", [`Could not save the master profile of Jane Doe (jane.doe@example.com, +1 555 010 0199) with token ${TOKEN}`]);
    log.write("error", ["Could not read the job description at https://jobs.example.com/acme/123:", new Error("403")]);

    const text = await diagnostics();

    for (const secret of ["Jane", "Doe", "jane.doe@example.com", "555 010 0199", TOKEN, "jobs.example.com"]) expect(text).not.toContain(secret);
    expect(text).toContain("Could not save the master profile of");
  });

  it("keeps only each error's first line and its stack, so CV text or a job description dumped into one is left out", async () => {
    const summary = (sampleCv.sections[0] as { text: string }).text;
    const log = createLogFile({ dir });
    log.write("error", [`Invalid CV:\n${JSON.stringify(sampleCv, null, 2)}\nJob description:\nWe are hiring a Rust engineer for our payments team`]);
    log.write("error", [new Error(`Could not parse ${"x".repeat(2_000)}`)]);

    const text = await diagnostics();

    expect(text).toContain("ERROR Invalid CV:");
    expect(text).not.toContain(summary.slice(0, 40));
    expect(text).not.toContain("Globex");
    expect(text).not.toContain("payments team");
    expect(text).toMatch(/Could not parse x+…\n {4}at /);
    expect(text).not.toContain("x".repeat(600));
  });

  it("says so when there are no errors, and makes no network request", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    expect(await diagnostics()).toContain("No recent errors.");
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});

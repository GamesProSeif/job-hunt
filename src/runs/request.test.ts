import { describe, expect, it } from "vitest";
import { openDb } from "@/db/client";
import { createRunKindRegistry, defineRunKind } from "./registry";
import { requestRun } from "./request";
import { createScheduler } from "./scheduler";
import { listRuns } from "./store";

const kind = (id: string, usesClaudeCode: boolean) =>
  defineRunKind<unknown>({ id, label: id, pluralLabel: `${id}s`, timeoutMs: 1000, usesClaudeCode, execute: () => new Promise(() => {}) });

const outdated = { kind: "outdated" as const, message: "too old", found: "2.0.0", minimum: "2.1.332" };
const found = async () => ({ ok: true as const, path: "/opt/claude", version: "2.1.332" });

function setup(check: () => ReturnType<typeof found> | Promise<{ ok: false; error: typeof outdated }>) {
  const db = openDb(":memory:");
  const kinds = createRunKindRegistry([kind("ai", true), kind("plain", false)]);
  const scheduler = createScheduler({ db, kinds, checkClaude: found });
  return { db, request: (id: string) => requestRun({ scheduler, kinds, check }, id) };
}

describe("requesting a run", () => {
  it("creates no run and returns the typed error when Claude Code fails the check", async () => {
    const { db, request } = setup(async () => ({ ok: false, error: outdated }));

    expect(await request("ai")).toEqual({ ok: false, error: outdated });
    expect(listRuns(db)).toEqual([]);
  });

  it("starts the run when Claude Code passes", async () => {
    const { db, request } = setup(found);

    const result = await request("ai");

    expect(result).toMatchObject({ ok: true, run: { kind: "ai", status: "running" } });
    expect(listRuns(db)).toHaveLength(1);
  });

  it("does not check Claude Code for a kind that does not use it", async () => {
    const { request } = setup(async () => ({ ok: false, error: outdated }));

    expect(await request("plain")).toMatchObject({ ok: true });
  });
});

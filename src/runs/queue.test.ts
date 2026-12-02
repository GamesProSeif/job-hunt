import { describe, expect, it } from "vitest";
import { createRunKindRegistry, defineRunKind } from "./registry";
import { describeRunUsage, queuePositions, runUsage } from "./queue";
import type { Run } from "./store";
import type { RunStatus } from "./types";

const kind = (id: string, pluralLabel: string) => defineRunKind({ id, label: id, pluralLabel, timeoutMs: 1, execute: async () => null });
const kinds = createRunKindRegistry([kind("lead-search", "lead searches"), kind("tailor", "tailorings")]);

let nextId = 1;
const run = (kindId: string, status: RunStatus): Run => ({
  id: nextId++,
  kind: kindId,
  status,
  input: null,
  createdAt: new Date(0),
  startedAt: null,
  finishedAt: null,
  error: null,
  result: null,
  restartedFromId: null,
});

describe("queue positions", () => {
  it("numbers queued runs from 1, oldest first, whatever their kind, and skips the others", () => {
    const runs = [run("lead-search", "running"), run("lead-search", "queued"), run("tailor", "succeeded"), run("tailor", "queued"), run("lead-search", "queued")];

    const positions = queuePositions([...runs].reverse());

    expect(positions.size).toBe(3);
    expect([runs[1], runs[3], runs[4]].map((queued) => positions.get(queued.id))).toEqual([1, 2, 3]);
  });
});

describe("the limits in use", () => {
  it("counts running and waiting runs per kind and overall", () => {
    const usage = runUsage([run("lead-search", "running"), run("tailor", "waiting"), run("tailor", "queued"), run("lead-search", "failed")], kinds);

    expect(usage).toEqual({
      overall: { active: 2, limit: 2 },
      kinds: [
        { id: "lead-search", pluralLabel: "lead searches", active: 1, queued: 0, limit: 1 },
        { id: "tailor", pluralLabel: "tailorings", active: 1, queued: 1, limit: 1 },
      ],
    });
  });

  it("describes the limits in words, listing only kinds that have an active or queued run", () => {
    const text = describeRunUsage(runUsage([run("lead-search", "running"), run("lead-search", "queued")], kinds));

    expect(text).toBe("1 of 1 lead searches, 1 of 2 overall");
    expect(describeRunUsage(runUsage([], kinds))).toBe("0 of 2 overall");
  });
});

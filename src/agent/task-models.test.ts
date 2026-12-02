import { beforeEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "@/db/client";
import { getTaskModel, MODEL_OPTIONS, setTaskModel, TASKS, TaskModelValidationError } from "./task-models";

let db: Db;
beforeEach(() => {
  db = openDb(":memory:");
});

describe("task models", () => {
  it("lists the six tasks with their defaults", () => {
    expect(Object.fromEntries(TASKS.map((t) => [t.id, t.defaultModel]))).toEqual({
      tailoring: "claude-opus-5-5",
      "setup-extraction": "claude-opus-5-5",
      "cover-letter": "claude-sonnet-5-5",
      "lead-search": "claude-sonnet-5-5",
      "ai-ats-check": "claude-sonnet-5-5",
      "posting-reading": "claude-sonnet-5-5",
    });
    expect(TASKS.every((t) => t.label)).toBe(true);
  });

  it("offers Opus, Sonnet and Haiku", () => {
    expect(MODEL_OPTIONS.map((m) => m.value)).toEqual(["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"]);
  });

  it("uses the default until set, then the chosen model for that task only", () => {
    expect(getTaskModel(db, "lead-search")).toBe("claude-sonnet-5-5");
    setTaskModel(db, "lead-search", "claude-haiku-5-5");
    expect(getTaskModel(db, "lead-search")).toBe("claude-haiku-5-5");
    expect(getTaskModel(db, "tailoring")).toBe("claude-opus-5-5");
  });

  it("refuses an unknown model or task, keeping what was set", () => {
    setTaskModel(db, "tailoring", "claude-haiku-5-5");
    expect(() => setTaskModel(db, "tailoring", "gpt-4")).toThrow(TaskModelValidationError);
    expect(() => setTaskModel(db, "nope" as never, "claude-haiku-5-5")).toThrow(TaskModelValidationError);
    expect(getTaskModel(db, "tailoring")).toBe("claude-haiku-5-5");
  });
});

import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { settings } from "@/db/schema";

const OPUS = "claude-opus-5-5";
const SONNET = "claude-sonnet-5-5";
const HAIKU = "claude-haiku-5-5";

/** The models a task can use, as select options. */
export const MODEL_OPTIONS = [
  { value: OPUS, label: "Opus" },
  { value: SONNET, label: "Sonnet" },
  { value: HAIKU, label: "Haiku" },
] as const;

export type ModelId = (typeof MODEL_OPTIONS)[number]["value"];

/** Every task that calls a Claude model, with its label and default model. */
export const TASKS = [
  { id: "tailoring", label: "CV tailoring", defaultModel: OPUS },
  { id: "setup-extraction", label: "Setup extraction", defaultModel: OPUS },
  { id: "cover-letter", label: "Cover letter", defaultModel: SONNET },
  { id: "lead-search", label: "Lead search", defaultModel: SONNET },
  { id: "ai-ats-check", label: "AI ATS check", defaultModel: SONNET },
  { id: "posting-reading", label: "Reading postings", defaultModel: SONNET },
] as const satisfies readonly { id: string; label: string; defaultModel: ModelId }[];

export type TaskId = (typeof TASKS)[number]["id"];

/** The task or model is not one the app knows. Nothing was saved. */
export class TaskModelValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TaskModelValidationError";
  }
}

const keyOf = (task: TaskId) => `model:${task}`;
const isModel = (value: unknown): value is ModelId => MODEL_OPTIONS.some((m) => m.value === value);
const taskOf = (task: string) => TASKS.find((t) => t.id === task);

/** The model for `task`: what the user chose, else the task's default. */
export function getTaskModel(db: Db, task: TaskId): ModelId {
  const row = db.select({ value: settings.value }).from(settings).where(eq(settings.key, keyOf(task))).get();
  return isModel(row?.value) ? row.value : taskOf(task)!.defaultModel;
}

/** Choose the model for `task`. Throws `TaskModelValidationError` for an unknown task or model. */
export function setTaskModel(db: Db, task: TaskId, model: string): void {
  if (!taskOf(task)) throw new TaskModelValidationError(`Unknown task: ${task}.`);
  if (!isModel(model)) throw new TaskModelValidationError(`Unknown model: ${model}.`);
  db.insert(settings)
    .values({ key: keyOf(task), value: model })
    .onConflictDoUpdate({ target: settings.key, set: { value: model, updatedAt: new Date() } })
    .run();
}

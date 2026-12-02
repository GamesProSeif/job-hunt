/** Where an agent run is. */
export const RUN_STATUSES = ["queued", "running", "waiting", "succeeded", "failed", "cancelled", "interrupted"] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

/** Statuses that hold a slot against the limits: the agent is working, or waiting for the user's answer. */
export const ACTIVE_STATUSES = ["running", "waiting"] as const satisfies readonly RunStatus[];
/** Statuses a run never leaves (a restart is a new attempt, see the glossary). */
export const FINAL_STATUSES = ["succeeded", "failed", "cancelled", "interrupted"] as const satisfies readonly RunStatus[];
/** Statuses the app interrupts when it starts: the run was lost when the process ended. */
export const SWEPT_STATUSES = ["queued", "running", "waiting"] as const satisfies readonly RunStatus[];

export const isActiveStatus = (status: RunStatus): boolean => (ACTIVE_STATUSES as readonly RunStatus[]).includes(status);
export const isFinalStatus = (status: RunStatus): boolean => (FINAL_STATUSES as readonly RunStatus[]).includes(status);

/** Tool results longer than this are cut when stored. */
export const MAX_TOOL_RESULT_LENGTH = 2000;

/**
 * What a run event records, without its position in the run. Our own shape, independent of the Claude SDK's messages,
 * so the UI and restarts do not depend on them. Every type is stored whole except `tool-result` (see `truncated`).
 */
export type RunEventPayload =
  /** The agent's words. */
  | { type: "text"; text: string }
  /** The agent's thinking. */
  | { type: "reasoning"; text: string }
  /** The agent calling a tool; `id` pairs it with its `tool-result`. */
  | { type: "tool-call"; id: string; name: string; input: unknown }
  /** A tool's output, as text, cut to `MAX_TOOL_RESULT_LENGTH` characters (`truncated` says whether it was). */
  | { type: "tool-result"; id: string; name?: string; output: string; truncated: boolean; isError?: boolean }
  /** The agent's plan: its steps, in order. A later plan replaces the earlier one. */
  | { type: "plan"; steps: string[] }
  /** The agent finished a step of its plan, by index. */
  | { type: "step-done"; step: number }
  /** The agent asked the user something; `id` pairs it with its `answer`. `options` are suggested answers. */
  | { type: "question"; id: string; text: string; hint?: string; options?: string[] }
  /** The user's answer to a question; blank `text` means the user skipped it. */
  | { type: "answer"; id: string; text: string }
  /**
   * The run changed state. `state` is a `RunStatus` for the framework's transitions (the last of these on a finished run
   * is its final status), or a phase a kind reports itself, such as "finishing".
   */
  | { type: "status"; state: string; message?: string };

export type RunEventType = RunEventPayload["type"];

/** The types a run event can have, for validation and display. */
export const RUN_EVENT_TYPES = [
  "text",
  "reasoning",
  "tool-call",
  "tool-result",
  "plan",
  "step-done",
  "question",
  "answer",
  "status",
] as const satisfies readonly RunEventType[];

/**
 * What a caller gives to record: a `tool-result` carries its whole output, and the store cuts it and sets `truncated`
 * (so a stored `RunEvent` is also a valid input, which lets folds take either).
 */
export type RunEventInput = Exclude<RunEventPayload, { type: "tool-result" }> | (Omit<Extract<RunEventPayload, { type: "tool-result" }>, "truncated"> & { truncated?: boolean });

/** A stored run event, as the event stream sends it and the page folds it: JSON-safe (`at` is an ISO timestamp). */
export type RunEvent = RunEventPayload & {
  /** Position in the run, counting from 1. The stream resumes after a `seq`. */
  seq: number;
  at: string;
};

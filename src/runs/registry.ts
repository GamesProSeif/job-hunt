import type { Db } from "@/db/client";
import type { ClaudeCodeError } from "@/agent/claude-code-check";
import type { AnsweredQuestion, AskQuestion, AskResult } from "./questions";
import type { RunEventInput } from "./types";

/** What a running run's code gets from the framework. */
export type RunContext = {
  db: Db;
  runId: number;
  /** Aborted when the run is cancelled or times out; the run's code should stop work (and may ignore the rest). */
  signal: AbortSignal;
  /** Record a run event. Ignored once the run is over. */
  emit(event: RunEventInput): void;
  /**
   * Mark the run waiting for the user (true) or running again (false). A waiting run keeps its slot, and its time
   * budget stops counting. `ask` does this itself; nothing else needs it.
   */
  setWaiting(waiting: boolean): void;
  /**
   * Ask the user a batch of questions (the `ask_user` tool): stores `question` events, sets the run waiting and blocks
   * until the user answers (`answer` events, then running again). Blank answers come back as `skipped`. A question
   * already answered in an earlier attempt of this run (`priorAnswers`) is not asked again: it gets that answer.
   * Rejects when the run is cancelled or times out while waiting.
   */
  ask(questions: AskQuestion[]): Promise<AskResult>;
  /**
   * Answers the user gave in earlier attempts of this run (a restart), oldest first; empty for a fresh run. The kind
   * puts them in its prompt (`priorAnswersPrompt`), so the agent does not ask them again.
   */
  priorAnswers: readonly AnsweredQuestion[];
  /** The user's Claude Code, as found when the run left the queue. Set for a kind with `usesClaudeCode`. */
  claudeCode?: { path: string; version: string };
};

/** What a run's `result` holds when it failed because Claude Code was missing or too old when the run left the queue. */
export type ClaudeCodeFailureResult = { claudeCodeError: ClaudeCodeError };

/** The typed Claude Code error a failed run stored (see `ClaudeCodeFailureResult`), if that is why it failed. */
export function claudeCodeErrorOf(run: { result: unknown }): ClaudeCodeError | null {
  const error = (run.result as Partial<ClaudeCodeFailureResult> | null)?.claudeCodeError;
  return error && (error.kind === "missing" || error.kind === "outdated") ? error : null;
}

/** Throw this from `execute` to fail the run with a message, keeping a partial `result` (e.g. what was dropped). */
export class RunFailure extends Error {
  constructor(
    message: string,
    readonly result?: unknown,
  ) {
    super(message);
    this.name = "RunFailure";
  }
}

/**
 * A kind of agent run. Adding a kind means defining one of these and listing it in `src/runs/kinds.ts`; the scheduler,
 * event store, stream and `/runs` page need no change.
 */
export type RunKind<Input = unknown> = {
  /** Stored in `runs.kind`; never change it once runs exist. */
  id: string;
  /** Singular, capitalised: "Lead search". */
  label: string;
  /** For the limits line, lower case: "lead searches". */
  pluralLabel: string;
  /** How long the run may spend running (not queued or waiting) before it is failed. */
  timeoutMs: number;
  /**
   * The kind calls the user's Claude Code. The scheduler then checks it when the run leaves the queue: on failure the run
   * fails with the typed error (in `result.claudeCodeError`), else `ctx.claudeCode` is set. The kind reads its own model
   * from the task registry (`getTaskModel`).
   */
  usesClaudeCode?: boolean;
  /**
   * Do the work: record events with `ctx.emit`, resolve with the run's result (stored as `runs.result`), or throw
   * (a `RunFailure` to keep a partial result). Called when the run leaves the queue, with its stored input.
   */
  execute(ctx: RunContext, input: Input): Promise<unknown>;
};

/** Gives the type-checked `Input` to `execute` and stores the kind with it erased. */
export function defineRunKind<Input = undefined>(kind: RunKind<Input>): RunKind {
  return kind as RunKind;
}

export class UnknownRunKindError extends Error {
  constructor(readonly kindId: string) {
    super(`There is no run kind "${kindId}".`);
    this.name = "UnknownRunKindError";
  }
}

/** The run kinds the app knows. */
export type RunKindRegistry = {
  get(id: string): RunKind | undefined;
  /** Throws `UnknownRunKindError` for an unknown id. */
  require(id: string): RunKind;
  list(): RunKind[];
};

export function createRunKindRegistry(kinds: RunKind[]): RunKindRegistry {
  const byId = new Map<string, RunKind>();
  for (const kind of kinds) {
    if (byId.has(kind.id)) throw new Error(`Run kind "${kind.id}" is registered twice.`);
    byId.set(kind.id, kind);
  }
  return {
    get: (id) => byId.get(id),
    require(id) {
      const kind = byId.get(id);
      if (!kind) throw new UnknownRunKindError(id);
      return kind;
    },
    list: () => [...byId.values()],
  };
}

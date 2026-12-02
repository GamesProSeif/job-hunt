import type { RunEvent } from "./types";

/**
 * How a run's events are shown: a generic mapping from stored run events to what a conversation view renders. It knows
 * nothing about a run's kind, so lead search and later kinds share it. No React, no Vercel AI SDK.
 */

/** A tool call is pending until its result arrives, `stopped` if the run ended first. */
export type ToolState = "pending" | "done" | "error" | "stopped";

export type DisplayTool = { kind: "tool"; key: string; id: string; name: string; input: unknown; state: ToolState; output: string | null; truncated: boolean };
export type DisplayQuestion = { kind: "question"; key: string; id: string; text: string; options: string[]; answer: string | null };

export type DisplayItem =
  | { kind: "message"; key: string; text: string }
  | { kind: "reasoning"; key: string; text: string }
  | DisplayTool
  /** Where the plan appears in the conversation; its steps are in `DisplayRun.plan`. */
  | { kind: "plan"; key: string }
  | DisplayQuestion
  /** An answer whose question is not among the events. */
  | { kind: "answer"; key: string; id: string; text: string }
  | { kind: "status"; key: string; state: string; message: string | null };

export type DisplayPlan = { steps: { text: string; done: boolean }[] };

export type DisplayRun = {
  /** In the order the events happened; a result or answer shows with its call or question. */
  items: DisplayItem[];
  /** The current plan as tasks; null until the agent has made one. */
  plan: DisplayPlan | null;
};

/** `finished`: the run is over, so a call still waiting for its result will not get one. */
export function toDisplay(events: readonly RunEvent[], options: { finished?: boolean } = {}): DisplayRun {
  const items: DisplayItem[] = [];
  const tools = new Map<string, DisplayTool>();
  const questions = new Map<string, DisplayQuestion>();
  let plan: DisplayPlan | null = null;
  let planItem = false;

  for (const event of events) {
    const key = String(event.seq);
    switch (event.type) {
      case "text":
        items.push({ kind: "message", key, text: event.text });
        break;
      case "reasoning":
        items.push({ kind: "reasoning", key, text: event.text });
        break;
      case "tool-call": {
        const item: DisplayTool = {
          kind: "tool",
          key,
          id: event.id,
          name: event.name,
          input: event.input,
          state: options.finished ? "stopped" : "pending",
          output: null,
          truncated: false,
        };
        tools.set(event.id, item);
        items.push(item);
        break;
      }
      case "tool-result": {
        let item = tools.get(event.id);
        if (!item) {
          item = { kind: "tool", key, id: event.id, name: event.name ?? "tool", input: null, state: "done", output: null, truncated: false };
          tools.set(event.id, item);
          items.push(item);
        }
        item.state = event.isError ? "error" : "done";
        item.output = event.output;
        item.truncated = event.truncated;
        break;
      }
      case "plan":
        plan = { steps: event.steps.map((text) => ({ text, done: false })) };
        if (!planItem) {
          items.push({ kind: "plan", key });
          planItem = true;
        }
        break;
      case "step-done":
        if (plan && Number.isInteger(event.step) && event.step >= 0 && event.step < plan.steps.length) plan.steps[event.step].done = true;
        break;
      case "question": {
        const item: DisplayQuestion = { kind: "question", key, id: event.id, text: event.text, options: event.options ?? [], answer: null };
        questions.set(event.id, item);
        items.push(item);
        break;
      }
      case "answer": {
        const question = questions.get(event.id);
        if (question) question.answer = event.text;
        else items.push({ kind: "answer", key, id: event.id, text: event.text });
        break;
      }
      case "status":
        items.push({ kind: "status", key, state: event.state, message: event.message ?? null });
        break;
    }
  }
  return { items, plan };
}

import type { RunEvent, RunEventInput } from "./types";

/** One question an agent asks with `ask_user`. `id` is the agent's own, unique within its batch. */
export type AskQuestion = {
  id: string;
  text: string;
  /** Why it asks, or what a good answer looks like. */
  hint?: string;
  /** Suggested answers, shown as chips. */
  suggestions?: string[];
};

/** What `ask_user` gives back: the answers given, and the ids of the questions the user skipped. */
export type AskResult = {
  answers: { id: string; text: string }[];
  skipped: string[];
};

/** A question asked in a run that the user has not answered yet, as the form shows it. `id` is the run event's id. */
export type PendingQuestion = { id: string; text: string; hint?: string; suggestions: string[] };

/** A question already answered (or skipped) in an earlier attempt of a run, for the restart prompt. */
export type AnsweredQuestion = {
  text: string;
  hint?: string;
  /** Null when the user skipped it. */
  answer: string | null;
};

type QuestionEvent = Extract<RunEventInput, { type: "question" }>;
type AnswerEvent = Extract<RunEventInput, { type: "answer" }>;

const isQuestion = (event: RunEventInput): event is QuestionEvent => event.type === "question";
const isAnswer = (event: RunEventInput): event is AnswerEvent => event.type === "answer";

/** The questions of a run's events that have no answer event yet, in the order asked. */
export function pendingQuestions(events: readonly (RunEvent | RunEventInput)[]): PendingQuestion[] {
  const answered = new Set(events.filter(isAnswer).map((event) => event.id));
  return events
    .filter(isQuestion)
    .filter((event) => !answered.has(event.id))
    .map((event) => ({ id: event.id, text: event.text, ...(event.hint && { hint: event.hint }), suggestions: event.options ?? [] }));
}

/** The questions of a run's events that were answered or skipped, in the order asked. */
export function answeredQuestions(events: readonly (RunEvent | RunEventInput)[]): AnsweredQuestion[] {
  const answers = new Map(events.filter(isAnswer).map((event) => [event.id, event.text.trim()]));
  return events
    .filter(isQuestion)
    .filter((event) => answers.has(event.id))
    .map((event) => ({ text: event.text, ...(event.hint && { hint: event.hint }), answer: answers.get(event.id) || null }));
}

/**
 * The part of a restart prompt that carries earlier answers, or "" when there are none. Every run kind adds this to the
 * prompt it builds from its input, so a restarted run never asks an answered question again.
 */
export function priorAnswersPrompt(answered: readonly AnsweredQuestion[]): string {
  if (answered.length === 0) return "";
  const lines = answered.map(
    ({ text, answer }, index) => `${index + 1}. Question: ${text}\n   ${answer === null ? "The user skipped this question; do not ask it again." : `Answer: ${answer}`}`,
  );
  return `\n\nYou already asked me these questions in an earlier attempt. Use the answers and do not ask them again:\n${lines.join("\n")}`;
}

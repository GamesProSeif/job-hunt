"use client";

import { useState, useTransition } from "react";
import { SendIcon } from "lucide-react";
import { answerRunAction } from "@/app/runs/actions";
import { announceRunsChanged } from "@/components/runs-changed";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { PendingQuestion } from "@/runs/questions";

/** The page's sticky top bar (on narrow screens) and the editor bars are under this height. */
const TOP_BAR_PX = 64;

/**
 * Once the answers are sent, the questions go away and the page shortens: bring the card the run belongs to (Tailor
 * CV, the AI ATS check, ...) back into view from its top, or the top of the page when the form is not in a card.
 */
function scrollToRun(form: HTMLElement) {
  const card = form.closest<HTMLElement>('[data-slot="card"]');
  const top = card ? Math.max(0, card.getBoundingClientRect().top + window.scrollY - TOP_BAR_PX) : 0;
  window.scrollTo({ top, behavior: "smooth" });
}

/**
 * The questions a waiting run asked, with one answer box each (suggestions fill the box as chips). Leaving a box blank
 * skips that question. Submitting answers them all at once and the run carries on. Used on `/runs` and inline on the
 * pages of features that start runs.
 */
export function RunQuestionsForm({ runId, questions }: { runId: number; questions: readonly PendingQuestion[] }) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  if (questions.length === 0) return null;

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const form = event.currentTarget;
    startTransition(async () => {
      const result = await answerRunAction(runId, answers);
      if (result.status === "error") setError(result.message);
      else scrollToRun(form);
      announceRunsChanged();
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4 rounded-lg border p-4" aria-label="The agent is asking you">
      <p className="text-sm font-medium">The agent needs your input. Leave a question blank to skip it.</p>
      {questions.map((question) => {
        const inputId = `run-${runId}-${question.id}`;
        return (
          <div key={question.id} className="space-y-2">
            <Label htmlFor={inputId}>{question.text}</Label>
            {question.hint && <p className="text-sm text-muted-foreground">{question.hint}</p>}
            {question.suggestions.length > 0 && (
              <div className="flex flex-wrap gap-2" role="group" aria-label="Suggested answers">
                {question.suggestions.map((suggestion) => (
                  <Button
                    key={suggestion}
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setAnswers((current) => ({ ...current, [question.id]: suggestion }))}
                  >
                    {suggestion}
                  </Button>
                ))}
              </div>
            )}
            <Textarea
              id={inputId}
              name={question.id}
              rows={2}
              value={answers[question.id] ?? ""}
              onChange={(event) => setAnswers((current) => ({ ...current, [question.id]: event.target.value }))}
              disabled={pending}
            />
          </div>
        );
      })}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          <SendIcon data-icon="inline-start" />
          Send answers
        </Button>
        {error && <span className="text-sm text-destructive">{error}</span>}
      </div>
    </form>
  );
}

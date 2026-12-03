import { z } from "zod";
import { getTaskModel } from "@/agent/task-models";
import { ApplicationNotFoundError } from "@/applications/applications";
import type { AskQuestion, AskResult } from "@/runs/questions";
import { defineRunKind, RunFailure, type RunKind } from "@/runs/registry";
import type { CoverLetterAgent, CoverLetterToolResult, CoverLetterTools } from "./claude-cover-letter-agent";
import { checkCoverLetter, CoverLetterBlockedError, getCoverLetterContext } from "./cover-letter-context";
import { getCoverLetter, saveCoverLetter } from "./cover-letters";

/** The run kind id of a cover letter run, as stored in `runs.kind`. */
export const COVER_LETTER_KIND = "cover-letter";

/** What a cover letter run is started with: the application whose cover letter it writes. */
export type CoverLetterRunInput = { applicationId: number };

const inputSchema = z.object({ applicationId: z.number().int() });

/** What a succeeded cover letter run recorded in its `result`. */
export type CoverLetterRunResult = {
  /** Whether the saved letter replaced one the application already had. */
  replacedExisting: boolean;
};

/** About 10 minutes of running time; the time spent waiting for answers does not count. */
const COVER_LETTER_TIMEOUT_MS = 10 * 60 * 1000;

const ASK_REFUSAL =
  "You can no longer ask questions: questions come once, before the first draft. Continue with what you have: the master profile, the CV version, the job description and the answers you got.";

const ALREADY_SAVED = "The cover letter is already saved; finish now.";

/**
 * The cover letter run kind, writing with `agent`. The agent works through tools the kind gives it (read the context,
 * check a draft, save the letter, ask the user) and the kind enforces the rules in code: questions only before the first
 * check or save, and a save only for a letter that validates, fits one page and states no number missing from the
 * master profile, the linked CV version, the job description and the user's answers. A save replaces the application's
 * cover letter; the run never fails after one, whatever happens to the agent.
 */
export function createCoverLetterKind(agent: CoverLetterAgent): RunKind {
  return defineRunKind<unknown>({
    id: COVER_LETTER_KIND,
    label: "Cover letter run",
    pluralLabel: "cover letter runs",
    timeoutMs: COVER_LETTER_TIMEOUT_MS,
    usesClaudeCode: true,
    async execute({ db, signal, emit, ask, priorAnswers, claudeCode }, rawInput) {
      if (!claudeCode) throw new Error("Claude Code was not checked before the cover letter run started.");
      const parsedInput = inputSchema.safeParse(rawInput);
      if (!parsedInput.success) throw new Error("The cover letter run was started without an application.");
      const { applicationId } = parsedInput.data;

      let context;
      try {
        context = getCoverLetterContext(db, applicationId);
      } catch (error) {
        if (error instanceof ApplicationNotFoundError) throw new Error(`Application ${applicationId} no longer exists.`);
        if (error instanceof CoverLetterBlockedError) throw new Error(error.message);
        throw error;
      }
      const stopped = () => new Error("The cover letter run was stopped.");

      // The facts the user gave in this run's questions, in earlier attempts and in this one.
      const answers: string[] = priorAnswers.flatMap((prior) => (prior.answer === null ? [] : [prior.answer]));
      let draftStarted = false;
      let saved: CoverLetterRunResult | null = null;
      // Set synchronously by a save, so two saves called at once cannot both get past the checks.
      let saving = false;

      const tools: CoverLetterTools = {
        readContext() {
          const { application, masterProfile, cvVersion, currentLetter } = context;
          const { id, company, position, postingUrl, jobDescription } = application;
          return {
            application: { id, company, position, postingUrl, jobDescription },
            masterProfile,
            cvVersion: { id: cvVersion.id, name: cvVersion.name, cv: cvVersion.cv },
            currentLetter,
          };
        },

        async ask(questions: AskQuestion[]): Promise<AskResult> {
          if (draftStarted) throw new Error(ASK_REFUSAL);
          const result = await ask(questions);
          answers.push(...result.answers.map((answer) => answer.text));
          return result;
        },

        async checkLetter(draft): Promise<CoverLetterToolResult> {
          draftStarted = true;
          if (saved) return { ok: false, problems: [ALREADY_SAVED] };
          const checked = await checkCoverLetter(context, draft, answers);
          return checked.ok ? { ok: true, report: { pageCount: checked.pageCount, grounded: true } } : checked;
        },

        async saveLetter(draft): Promise<CoverLetterToolResult> {
          draftStarted = true;
          if (saved || saving) return { ok: false, problems: [ALREADY_SAVED] };
          saving = true;
          const checked = await checkCoverLetter(context, draft, answers).finally(() => (saving = false));
          if (!checked.ok) return checked;
          // Cancelled or out of time while checking: save nothing.
          if (signal.aborted) throw stopped();

          const replacedExisting = getCoverLetter(db, applicationId) !== undefined;
          saveCoverLetter(db, applicationId, checked.letter);
          saved = { replacedExisting };
          return { ok: true, report: { saved: true, replacedExisting, pageCount: checked.pageCount } };
        },
      };

      try {
        await agent({
          executablePath: claudeCode.path,
          model: getTaskModel(db, "cover-letter"),
          application: { id: applicationId, company: context.application.company, position: context.application.position },
          priorAnswers,
          tools,
          signal,
          onEvent: emit,
        });
      } catch (error) {
        // A saved letter is the run's outcome: what the agent does after it cannot fail the run.
        if (!saved) throw error;
      }
      if (saved) return saved;
      if (signal.aborted) throw stopped();
      throw new RunFailure("The agent finished without saving a cover letter, so nothing was saved.");
    },
  });
}

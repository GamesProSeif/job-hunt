import { z } from "zod";
import { getTaskModel } from "@/agent/task-models";
import { ApplicationNotFoundError, getApplication } from "@/applications/applications";
import { NoMasterProfileError } from "@/cv/master-profile";
import { parseCv } from "@/cv/schema";
import { CvValidationError } from "@/cv/versions";
import type { AskQuestion, AskResult } from "@/runs/questions";
import { defineRunKind, RunFailure, type RunKind } from "@/runs/registry";
import { AI_ATS_CHECK_BLOCKER_MESSAGES } from "./ai-ats-check";
import type { StartAiAtsCheckResult } from "./ai-ats-run";
import type { TailorCvAgent, TailorCvToolResult, TailorCvTools } from "./claude-tailor-cv-agent";
import { findUngroundedItems, type UngroundedItem } from "./grounding";
import { checkTailoredDraft, compareAts, getTailoringContext, NoJobDescriptionError, saveTailoredVersion } from "./tailoring";

/** The run kind id of a tailoring run, as stored in `runs.kind`. */
export const TAILOR_CV_KIND = "tailor-cv";

/** What a tailoring run is started with: the application whose job description the CV is tailored for. */
export type TailorCvInput = { applicationId: number };

const inputSchema = z.object({ applicationId: z.number().int() });

/** Whether the AI ATS check on the saved version started, or why not. */
export type TailorCvAiAtsOutcome = { status: "started"; runId: number } | { status: "not-started"; reason: string };

/** What a succeeded tailoring run recorded in its `result`. */
export type TailorCvResult = {
  /** The version the run saved. */
  versionId: number;
  /** The version the application had until the run linked this one (it may be the CV that was sent), or null. */
  replacedVersionId: number | null;
  aiAtsCheck: TailorCvAiAtsOutcome;
};

/** About 15 minutes of running time; the time spent waiting for answers does not count. */
const TAILOR_CV_TIMEOUT_MS = 15 * 60 * 1000;

const ASK_REFUSAL =
  "You can no longer ask questions: questions come once, before the first draft. Continue with what you have: the master profile and the answers you got.";

const problem = (item: UngroundedItem): string =>
  `${item.kind} "${item.value}" (${item.path}) is not in the master profile or the user's answers`;

function aiAtsOutcome(result: StartAiAtsCheckResult): TailorCvAiAtsOutcome {
  switch (result.status) {
    case "started":
      return { status: "started", runId: result.run.id };
    case "blocked":
      return { status: "not-started", reason: result.reason === "not-found" ? "The application no longer exists." : AI_ATS_CHECK_BLOCKER_MESSAGES[result.reason] };
    case "claude-code":
      return { status: "not-started", reason: result.error.message };
  }
}

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * The tailoring run kind, tailoring with `agent`. The agent works through tools the kind gives it (read the context,
 * check a draft, save a version, ask the user) and the kind enforces the rules in code: questions only before the first
 * draft check or save, and a save only for a valid draft that passes the structure checks, fits the page limit and
 * states no employer, title, school, degree, date or contact detail missing from the master profile and the user's
 * answers. On a save it starts an AI ATS check with `startAiAtsCheck`; the run never fails after a save, whatever
 * happens to that check or to the agent.
 */
export function createTailorCvKind(agent: TailorCvAgent, startAiAtsCheck: (applicationId: number) => Promise<StartAiAtsCheckResult>): RunKind {
  return defineRunKind<unknown>({
    id: TAILOR_CV_KIND,
    label: "Tailoring run",
    pluralLabel: "tailoring runs",
    timeoutMs: TAILOR_CV_TIMEOUT_MS,
    usesClaudeCode: true,
    async execute({ db, signal, emit, ask, priorAnswers, claudeCode }, rawInput) {
      if (!claudeCode) throw new Error("Claude Code was not checked before the tailoring run started.");
      const parsedInput = inputSchema.safeParse(rawInput);
      if (!parsedInput.success) throw new Error("The tailoring run was started without an application.");
      const { applicationId } = parsedInput.data;

      let context;
      try {
        context = getTailoringContext(db, applicationId);
      } catch (error) {
        if (error instanceof ApplicationNotFoundError) throw new Error(`Application ${applicationId} no longer exists.`);
        if (error instanceof NoJobDescriptionError) throw new Error("The application has no job description to tailor the CV against.");
        if (error instanceof NoMasterProfileError) throw new Error("There is no master profile to tailor from. Fill it in on the Profile page first.");
        throw error;
      }
      const stopped = () => new Error("The tailoring run was stopped.");

      // The facts the user gave in this run's questions, in earlier attempts and in this one.
      const answers: string[] = priorAnswers.flatMap((prior) => (prior.answer === null ? [] : [prior.answer]));
      let draftStarted = false;
      let saved: TailorCvResult | null = null;

      const tools: TailorCvTools = {
        readContext() {
          const { application, masterProfile, compareWith, pageLimit } = context;
          const { id, company, position, postingUrl, jobDescription } = application;
          return {
            application: { id, company, position, postingUrl, jobDescription },
            masterProfile,
            compareWith: compareWith && { id: compareWith.id, name: compareWith.name, cv: compareWith.cv },
            pageLimit,
          };
        },

        async ask(questions: AskQuestion[]): Promise<AskResult> {
          if (draftStarted) throw new Error(ASK_REFUSAL);
          const result = await ask(questions);
          answers.push(...result.answers.map((answer) => answer.text));
          return result;
        },

        async checkDraft(draft): Promise<TailorCvToolResult> {
          draftStarted = true;
          if (saved) return { ok: false, problems: ["The CV is already saved; finish now."] };
          try {
            return { ok: true, report: await checkTailoredDraft(context, draft as never) };
          } catch (error) {
            if (error instanceof CvValidationError) return { ok: false, problems: error.issues.map((issue) => `${issue.path || "(draft)"}: ${issue.message}`) };
            throw error;
          }
        },

        async saveDraft(draft, options = {}): Promise<TailorCvToolResult> {
          draftStarted = true;
          if (saved) return { ok: false, problems: ["The CV is already saved; finish now."] };
          const parsed = parseCv(draft);
          if (!parsed.success) return { ok: false, problems: parsed.issues.map((issue) => `${issue.path || "(draft)"}: ${issue.message}`) };

          const ungrounded = findUngroundedItems(parsed.cv, context.masterProfile, answers);
          const ats = await compareAts(context, { cv: parsed.cv, versionId: null });
          const problems = [...ungrounded.map(problem), ...ats.after.problems];
          if (problems.length > 0) return { ok: false, problems };
          // Cancelled or out of time while checking: save nothing.
          if (signal.aborted) throw stopped();

          const replacedVersionId = getApplication(db, applicationId)?.cvVersionId ?? null;
          const version = saveTailoredVersion(db, context, { cv: parsed.cv, ...options });
          let aiAtsCheck: TailorCvAiAtsOutcome;
          try {
            aiAtsCheck = aiAtsOutcome(await startAiAtsCheck(applicationId));
          } catch (error) {
            aiAtsCheck = { status: "not-started", reason: errorMessage(error) };
          }
          saved = { versionId: version.id, replacedVersionId, aiAtsCheck };
          return { ok: true, report: { versionId: version.id, name: version.name, ats: { before: ats.before, after: { ...ats.after, versionId: version.id } } } };
        },
      };

      try {
        await agent({
          executablePath: claudeCode.path,
          model: getTaskModel(db, "tailoring"),
          application: { id: applicationId, company: context.application.company, position: context.application.position },
          priorAnswers,
          tools,
          signal,
          onEvent: emit,
        });
      } catch (error) {
        // A saved version is the run's outcome: what the agent does after it cannot fail the run.
        if (!saved) throw error;
      }
      if (saved) return saved;
      if (signal.aborted) throw stopped();
      throw new RunFailure("The agent finished without saving a CV version, so nothing was saved.");
    },
  });
}


import { z } from "zod";
import { getTaskModel } from "@/agent/task-models";
import { getApplication } from "@/applications/applications";
import { checkCv } from "@/ats/check";
import type { Cv } from "@/cv/schema";
import { getCvVersion } from "@/cv/versions";
import { getPageLimit } from "@/settings/page-limit";
import type { Db } from "@/db/client";
import { defineRunKind, RunFailure, type RunKind } from "@/runs/registry";
import { AiAtsValidationError, saveAiAtsCheck } from "./ai-ats";
import type { AiAtsResultInput } from "./ai-ats-schema";
import type { AiAtsAgent } from "./claude-ai-ats-agent";

/** The run kind id of an AI ATS check, as stored in `runs.kind`. */
export const AI_ATS_CHECK_KIND = "ai-ats-check";

/** What an AI ATS check run is started with: the application, and the CV version it will judge. */
export type AiAtsCheckInput = { applicationId: number; cvVersionId: number };

const inputSchema = z.object({ applicationId: z.number().int(), cvVersionId: z.number().int() });

/** What a succeeded AI ATS check run recorded in its `result`. */
export type AiAtsCheckRunResult = { checkId: number; score: number };

/** Why an AI ATS check cannot start for an application. */
export type AiAtsCheckBlocker = "no-cv-version" | "no-job-description";

/** The reason to show when the check cannot start. */
export const AI_ATS_CHECK_BLOCKER_MESSAGES: Record<AiAtsCheckBlocker, string> = {
  "no-cv-version": "This application has no CV version to check yet.",
  "no-job-description": "This application has no job description to check the CV against. Add one with Edit.",
};

/** A short run: one prompt, no tools. */
const AI_ATS_CHECK_TIMEOUT_MS = 5 * 60 * 1000;

/** The text an ATS extracts from a CV's PDF: what the structure checks read, and what the AI ATS check judges. */
export type ReadCvText = (cv: Cv, db: Db) => Promise<string>;

const readCvTextFromPdf: ReadCvText = async (cv, db) => (await checkCv(cv, getPageLimit(db))).text;

/**
 * The AI ATS check run kind, judging with `agent`. It gives the agent the application's job description and the text
 * extracted from the PDF of the CV version in its input, validates the structured output and stores it with
 * `saveAiAtsCheck`. A run that cannot start (no job description, version gone) or whose output is invalid fails with a
 * readable message and stores nothing.
 */
export function createAiAtsCheckKind(agent: AiAtsAgent, readCvText: ReadCvText = readCvTextFromPdf): RunKind {
  return defineRunKind<unknown>({
    id: AI_ATS_CHECK_KIND,
    label: "AI ATS check",
    pluralLabel: "AI ATS checks",
    timeoutMs: AI_ATS_CHECK_TIMEOUT_MS,
    usesClaudeCode: true,
    async execute({ db, signal, emit, claudeCode }, rawInput) {
      if (!claudeCode) throw new Error("Claude Code was not checked before the AI ATS check started.");
      const parsedInput = inputSchema.safeParse(rawInput);
      if (!parsedInput.success) throw new Error("The AI ATS check was started without an application and a CV version.");
      const { applicationId, cvVersionId } = parsedInput.data;
      const application = getApplication(db, applicationId);
      if (!application) throw new Error(`Application ${applicationId} no longer exists.`);
      if (!application.jobDescription.trim()) throw new Error("The application has no job description to check the CV against.");
      const version = getCvVersion(db, cvVersionId);
      if (!version) throw new Error(`CV version ${cvVersionId} no longer exists.`);

      const cvText = await readCvText(version.cv, db);
      if (signal.aborted) throw new Error("The AI ATS check was stopped.");
      const output = await agent({
        executablePath: claudeCode.path,
        model: getTaskModel(db, "ai-ats-check"),
        jobDescription: application.jobDescription,
        cvText,
        signal,
        onEvent: emit,
      });
      if (signal.aborted) throw new Error("The AI ATS check was stopped.");

      try {
        const check = saveAiAtsCheck(db, applicationId, output as AiAtsResultInput, cvVersionId);
        return { checkId: check.id, score: check.score } satisfies AiAtsCheckRunResult;
      } catch (error) {
        if (error instanceof AiAtsValidationError) {
          throw new RunFailure(`The agent's answer was not a valid AI ATS check, so nothing was saved.\n${error.issues.map((i) => `${i.path || "(answer)"}: ${i.message}`).join("\n")}`);
        }
        throw error;
      }
    },
  });
}

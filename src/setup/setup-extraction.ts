import { z } from "zod";
import { getTaskModel } from "@/agent/task-models";
import { getMasterProfile, setMasterProfile } from "@/cv/master-profile";
import { parseCv, type Cv } from "@/cv/schema";
import type { AskQuestion, AskResult } from "@/runs/questions";
import { defineRunKind, RunFailure, type RunKind } from "@/runs/registry";
import type { SetupExtractionAgent, SetupExtractionToolResult, SetupExtractionTools } from "./claude-setup-extraction-agent";
import { findRemovals } from "./merge-check";

/** The run kind id of a setup extraction run, as stored in `runs.kind`. */
export const SETUP_EXTRACTION_KIND = "setup-extraction";

/** What a setup extraction run is started with: the imported text, from a file and/or pasted. */
export type SetupExtractionRunInput = { text: string };

const inputSchema = z.object({ text: z.string().trim().min(1) });

/** What a succeeded setup extraction run recorded in its `result`. */
export type SetupExtractionRunResult = {
  /** Whether the saved profile merged into one the install already had. */
  replacedExisting: boolean;
};

/** About 15 minutes of running time; the time spent waiting for answers does not count. */
const SETUP_EXTRACTION_TIMEOUT_MS = 15 * 60 * 1000;

const ASK_REFUSAL =
  "You can no longer ask questions: one ask_user call, before the profile is checked or saved. Continue with what you have: the imported text, the current master profile and the answers you got.";

const ASKED_ALREADY = "You already made your one ask_user call. Continue with what you have: the imported text, the current master profile and the answers you got.";

const ALREADY_SAVED = "The master profile is already saved; finish now.";

/**
 * The setup extraction run kind, extracting with `agent`. The agent works through tools the kind gives it (ask the
 * user, check a profile, save it) and the kind enforces the rules in code: one `ask_user` call, before any check or
 * save, and a save only for a profile that passes the CV schema and removes nothing from the current master profile
 * (the run merges: it adds and updates). The profile is saved once, at the end, so a run that fails, is cancelled or
 * is interrupted leaves it unchanged; the run never fails after a save, whatever happens to the agent.
 */
export function createSetupExtractionKind(agent: SetupExtractionAgent): RunKind {
  return defineRunKind<unknown>({
    id: SETUP_EXTRACTION_KIND,
    label: "Setup extraction run",
    pluralLabel: "setup extraction runs",
    timeoutMs: SETUP_EXTRACTION_TIMEOUT_MS,
    usesClaudeCode: true,
    async execute({ db, signal, emit, ask, priorAnswers, claudeCode }, rawInput) {
      if (!claudeCode) throw new Error("Claude Code was not checked before the setup extraction run started.");
      const parsedInput = inputSchema.safeParse(rawInput);
      if (!parsedInput.success) throw new Error("The setup extraction run was started without text to read.");
      const { text } = parsedInput.data;

      // Read when the run starts, so a restart merges into what the profile holds then.
      const masterProfile = getMasterProfile(db) ?? null;
      const stopped = () => new Error("The setup extraction run was stopped.");

      let asked = false;
      let checked = false;
      let saved: SetupExtractionRunResult | null = null;
      // Set synchronously by a save, so two saves called at once cannot both get past the checks.
      let saving = false;

      /** The profile as a valid CV that removes nothing, or the problems to fix. */
      function judge(draft: unknown): { ok: true; cv: Cv } | { ok: false; problems: string[] } {
        const parsed = parseCv(draft);
        if (!parsed.success) return { ok: false, problems: parsed.issues.map((issue) => `${issue.path || "(profile)"}: ${issue.message}`) };
        const removed = findRemovals(masterProfile ?? undefined, parsed.cv);
        if (removed.length > 0) {
          return { ok: false, problems: removed.map((item) => `${item} is in the current master profile and is missing here. The run merges: add and update, never remove. Put it back.`) };
        }
        return { ok: true, cv: parsed.cv };
      }

      const tools: SetupExtractionTools = {
        async ask(questions: AskQuestion[]): Promise<AskResult> {
          if (checked) throw new Error(ASK_REFUSAL);
          if (asked) throw new Error(ASKED_ALREADY);
          asked = true;
          return ask(questions);
        },

        async checkProfile(draft): Promise<SetupExtractionToolResult> {
          checked = true;
          if (saved) return { ok: false, problems: [ALREADY_SAVED] };
          const judged = judge(draft);
          return judged.ok ? { ok: true, report: { valid: true, removes: [] } } : judged;
        },

        async saveProfile(draft): Promise<SetupExtractionToolResult> {
          checked = true;
          if (saved || saving) return { ok: false, problems: [ALREADY_SAVED] };
          saving = true;
          try {
            const judged = judge(draft);
            if (!judged.ok) return judged;
            // Cancelled or out of time: save nothing.
            if (signal.aborted) throw stopped();
            setMasterProfile(db, judged.cv);
            saved = { replacedExisting: masterProfile !== null };
            return { ok: true, report: { saved: true, replacedExisting: saved.replacedExisting } };
          } finally {
            saving = false;
          }
        },
      };

      try {
        await agent({
          executablePath: claudeCode.path,
          model: getTaskModel(db, "setup-extraction"),
          text,
          masterProfile,
          priorAnswers,
          tools,
          signal,
          onEvent: emit,
        });
      } catch (error) {
        // A saved master profile is the run's outcome: what the agent does after it cannot fail the run.
        if (!saved) throw error;
      }
      if (saved) return saved;
      if (signal.aborted) throw stopped();
      throw new RunFailure("The agent finished without saving a master profile, so nothing was saved.");
    },
  });
}

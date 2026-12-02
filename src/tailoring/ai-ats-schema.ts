import { z } from "zod";

const nonEmpty = z.string().trim().min(1, "Required");

/**
 * Claude's reading of an application's job description against the text an ATS extracts from one CV version: the
 * requirements the CV meets (with evidence), the ones it misses, and an overall score.
 */
export const aiAtsResultSchema = z.object({
  /** Claude's overall judgement of how well the CV covers the job, from 0 to 100, weighing must-haves above nice-to-haves. */
  score: z.number({ error: "Give a score from 0 to 100." }).int("The score must be a whole number.").min(0, "The score is from 0 to 100.").max(100, "The score is from 0 to 100."),
  /** Requirements the CV meets, each with the CV text that shows it. */
  matched: z.array(z.object({ requirement: nonEmpty, evidence: nonEmpty })),
  /** Requirements the CV does not show; `note` says what would cover it, if anything true would. */
  missing: z.array(z.object({ requirement: nonEmpty, note: nonEmpty.optional() })),
});

export type AiAtsResult = z.infer<typeof aiAtsResultSchema>;
export type AiAtsResultInput = z.input<typeof aiAtsResultSchema>;

/**
 * The JSON schema an agent's answer is asked to match, built from `aiAtsResultSchema`. Claude Code validates it as
 * draft-07, not the default draft 2020-12. The run still validates the answer with `aiAtsResultSchema`.
 */
export const AI_ATS_OUTPUT_JSON_SCHEMA = z.toJSONSchema(aiAtsResultSchema, { target: "draft-7", io: "input" });

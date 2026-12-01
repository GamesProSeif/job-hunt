import { z } from "zod";

const nonEmpty = z.string().trim().min(1, "Required");

/**
 * Claude's reading of a job description against a CV, for the requirements the rule-based keyword list misses
 * (synonyms, unlisted skills and tools, generic role titles). Kept apart from the rule-based score: it has none.
 */
export const aiAtsResultSchema = z.object({
  /** Requirements the CV meets, each with the CV text that shows it. */
  matched: z.array(z.object({ requirement: nonEmpty, evidence: nonEmpty })),
  /** Requirements the CV does not show; `note` says what would cover it, if anything true would. */
  missing: z.array(z.object({ requirement: nonEmpty, note: nonEmpty.optional() })),
});

export type AiAtsResult = z.infer<typeof aiAtsResultSchema>;
export type AiAtsResultInput = z.input<typeof aiAtsResultSchema>;

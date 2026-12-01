import { z } from "zod";

const nonEmpty = z.string().trim().min(1, "Required");

/**
 * A cover letter's own content. Its header (the sender's name and contact details) is not stored here: it comes
 * from the CV version of the application it belongs to, so the letter and the CV always match.
 */
export const coverLetterSchema = z.object({
  /** Who the letter is addressed to: a person (optional) at the company. */
  recipient: z.object({
    name: nonEmpty.optional(),
    company: nonEmpty,
  }),
  /** "Dear Hiring Manager," */
  greeting: nonEmpty,
  paragraphs: z.array(nonEmpty).min(1, "Write at least one paragraph"),
  /** "Kind regards," — the sender's name is printed under it. */
  signOff: nonEmpty,
});

export type CoverLetter = z.infer<typeof coverLetterSchema>;
export type CoverLetterInput = z.input<typeof coverLetterSchema>;

export type CoverLetterIssue = { path: string; message: string };
export type ParseCoverLetterResult =
  | { success: true; letter: CoverLetter }
  | { success: false; issues: CoverLetterIssue[] };

/** Validate unknown input as a cover letter, reporting each problem by its dotted field path. */
export function parseCoverLetter(input: unknown): ParseCoverLetterResult {
  const result = coverLetterSchema.safeParse(input);
  if (result.success) return { success: true, letter: result.data };
  return {
    success: false,
    issues: result.error.issues.map((issue) => ({ path: issue.path.map(String).join("."), message: issue.message })),
  };
}

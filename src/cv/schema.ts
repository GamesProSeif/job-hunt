import { z } from "zod";

/** A month-precision (or year-only) date, rendered as "Sep 2025" or "2022". */
export const cvDateSchema = z.object({
  year: z.number({ error: "Enter a year, e.g. 2024" }).int().min(1900).max(2100),
  month: z.number().int().min(1).max(12).optional(),
});

const nonEmpty = z.string().trim().min(1, "Required");
const bullets = z.array(nonEmpty).default([]);

export const cvHeaderSchema = z.object({
  name: nonEmpty,
  title: nonEmpty,
  email: z.email("Enter an email address"),
  phone: nonEmpty.optional(),
  location: nonEmpty.optional(),
  website: nonEmpty.optional(),
  linkedin: nonEmpty.optional(),
  github: nonEmpty.optional(),
});

/** An experience or education entry: organisation + location, title + dates, bullets. */
export const cvEntrySchema = z.object({
  organisation: nonEmpty,
  location: nonEmpty.optional(),
  title: nonEmpty,
  start: cvDateSchema.optional(),
  end: z.union([cvDateSchema, z.literal("present")]).optional(),
  bullets,
});

export const cvProjectSchema = z.object({
  name: nonEmpty,
  url: nonEmpty.optional(),
  bullets,
});

export const cvSkillGroupSchema = z.object({
  label: nonEmpty,
  items: z.array(nonEmpty).min(1),
});

/** A list section's entry: a certification, award, publication, volunteering role and so on. A single date is `start` alone. */
export const cvListEntrySchema = z.object({
  title: nonEmpty,
  subtitle: nonEmpty.optional(),
  start: cvDateSchema.optional(),
  end: z.union([cvDateSchema, z.literal("present")]).optional(),
  bullets,
});

/** A language the person speaks; `proficiency` is free text ("Native", "Fluent", "B2"). */
export const cvLanguageSchema = z.object({
  language: nonEmpty,
  proficiency: nonEmpty.optional(),
});

export const cvSectionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("summary"), heading: nonEmpty.default("Summary"), text: nonEmpty }),
  z.object({
    kind: z.literal("experience"),
    heading: nonEmpty.default("Experience"),
    entries: z.array(cvEntrySchema),
  }),
  z.object({
    kind: z.literal("education"),
    heading: nonEmpty.default("Education"),
    entries: z.array(cvEntrySchema),
  }),
  z.object({
    kind: z.literal("projects"),
    heading: nonEmpty.default("Projects"),
    entries: z.array(cvProjectSchema),
  }),
  z.object({
    kind: z.literal("skills"),
    heading: nonEmpty.default("Skills"),
    groups: z.array(cvSkillGroupSchema),
  }),
  /** A heading of the user's choice ("Certifications", "Awards", ...) over titled entries. */
  z.object({
    kind: z.literal("list"),
    heading: nonEmpty,
    entries: z.array(cvListEntrySchema),
  }),
  z.object({
    kind: z.literal("languages"),
    heading: nonEmpty.default("Languages"),
    entries: z.array(cvLanguageSchema),
  }),
]);

/** A complete, structured CV. Sections render in the order given. */
export const cvSchema = z.object({
  header: cvHeaderSchema,
  sections: z.array(cvSectionSchema),
});

export type Cv = z.infer<typeof cvSchema>;
export type CvInput = z.input<typeof cvSchema>;
export type CvDate = z.infer<typeof cvDateSchema>;
export type CvEntry = z.infer<typeof cvEntrySchema>;
export type CvListEntry = z.infer<typeof cvListEntrySchema>;
export type CvLanguage = z.infer<typeof cvLanguageSchema>;
export type CvSection = z.infer<typeof cvSectionSchema>;

export type CvIssue = { path: string; message: string };
export type ParseCvResult =
  | { success: true; cv: Cv }
  | { success: false; issues: CvIssue[] };

/** Validate unknown input as a CV, reporting each problem by its dotted field path. */
export function parseCv(input: unknown): ParseCvResult {
  const result = cvSchema.safeParse(input);
  if (result.success) return { success: true, cv: result.data };
  return {
    success: false,
    issues: result.error.issues.map((issue) => ({
      path: issue.path.map(String).join("."),
      message: issue.message,
    })),
  };
}

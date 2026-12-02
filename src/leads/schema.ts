import { z } from "zod";

/** How a role is worked. */
export const WORK_MODES = ["remote", "hybrid", "on-site"] as const;
export type WorkMode = (typeof WORK_MODES)[number];

/** How each work mode is shown. */
export const WORK_MODE_LABELS: Record<WorkMode, string> = { remote: "Remote", hybrid: "Hybrid", "on-site": "On-site" };

/** Where a leads run is: running until the agent finishes, then succeeded or failed. */
export type LeadRunStatus = "running" | "succeeded" | "failed";

/** A lead the agent returned that failed validation or was filtered out, with why. */
export type DroppedLead = {
  /** The lead's position in the agent's output (0-based). */
  index: number;
  /** "Company: Role", or whatever identifies the lead best. */
  label: string;
  reasons: string[];
};

const required = (what: string) => z.string({ error: `Give the ${what}.` }).trim().min(1, `Give the ${what}.`);

/** One lead as the agent must return it. */
export const leadSchema = z.object({
  company: required("company"),
  role: required("role"),
  postingUrl: z
    .string({ error: "Give the posting's full URL, starting with https://." })
    .trim()
    .pipe(z.url({ protocol: /^https?$/, error: "Give the posting's full URL, starting with https://." })),
  location: required("location, as the posting states it"),
  workMode: z.enum(WORK_MODES, { error: "Give the work mode: remote, hybrid or on-site." }),
  // The run checks it against the location targets and drops a lead that matches none, so a bad value is not a schema error.
  targetIndex: z
    .unknown()
    .optional()
    .transform((index) => (typeof index === "number" && Number.isInteger(index) ? index : null)),
  salary: z
    .string()
    .trim()
    .nullish()
    .transform((salary) => salary || null),
  fitScore: z
    .number({ error: "Give a fit score from 0 to 100." })
    .min(0, "Give a fit score from 0 to 100.")
    .max(100, "Give a fit score from 0 to 100.")
    .transform(Math.round),
  rationale: required("rationale: why the role fits"),
  source: required("source the lead was found on"),
});

export type LeadInput = z.input<typeof leadSchema>;
export type ValidLead = z.output<typeof leadSchema>;

/** The agent's output: a list of leads, or an object holding one under `leads`. */
function leadList(output: unknown): unknown[] | undefined {
  if (Array.isArray(output)) return output;
  if (output && typeof output === "object" && Array.isArray((output as { leads?: unknown }).leads)) {
    return (output as { leads: unknown[] }).leads;
  }
  return undefined;
}

/** How a lead is named in reports: "Company: Role", or whichever of the two is known. */
export function leadLabel(company: string | undefined, role: string | undefined): string | undefined {
  const parts = [company, role].filter((part): part is string => Boolean(part?.trim())).map((part) => part.trim());
  return parts.length ? parts.join(": ") : undefined;
}

function labelOf(raw: object, index: number): string {
  const text = (key: string) => {
    const value = (raw as Record<string, unknown>)[key];
    return typeof value === "string" ? value : undefined;
  };
  return leadLabel(text("company"), text("role")) ?? `Lead ${index + 1}`;
}

/** A lead that passed validation, with its position in the agent's output. */
export type ParsedLead = { index: number; lead: ValidLead };

/** The agent's output, validated: either unusable as a whole, or its valid leads and the dropped ones with why. */
export type ParsedLeads = { usable: false; error: string } | { usable: true; leads: ParsedLead[]; dropped: DroppedLead[] };

/** Validate the agent's leads one by one: valid ones are kept, each invalid one is dropped with its reasons. */
export function parseLeads(output: unknown): ParsedLeads {
  const list = leadList(output);
  if (!list) return { usable: false, error: "The agent did not return a list of leads." };
  const leads: ParsedLead[] = [];
  const dropped: DroppedLead[] = [];
  list.forEach((raw, index) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      dropped.push({ index, label: `Lead ${index + 1}`, reasons: ["The lead is not an object."] });
      return;
    }
    const parsed = leadSchema.safeParse(raw);
    if (parsed.success) leads.push({ index, lead: parsed.data });
    else {
      const reasons = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
      dropped.push({ index, label: labelOf(raw, index), reasons });
    }
  });
  return { usable: true, leads, dropped };
}

/**
 * The JSON schema the agent's answer is asked to match: the lead's fields and types, without the rules, so an
 * invalid lead reaches `parseLeads` to be dropped and reported on its own instead of failing the whole answer.
 */
export const LEADS_OUTPUT_JSON_SCHEMA = z.toJSONSchema(
  z.object({
    leads: z.array(
      z.object({
        company: z.string(),
        role: z.string(),
        postingUrl: z.string(),
        location: z.string(),
        workMode: z.enum(WORK_MODES),
        targetIndex: z.number(),
        salary: z.string().optional(),
        fitScore: z.number(),
        rationale: z.string(),
        source: z.string(),
      }),
    ),
  }),
  // Claude Code validates the schema as draft-07 and rejects the default draft 2020-12 one.
  { target: "draft-7" },
);

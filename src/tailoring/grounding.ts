import type { Cv, CvDate } from "@/cv/schema";

/** What kind of fact a draft states that the master profile or the user's answers must back. */
export type UngroundedKind = "name" | "email" | "phone" | "location" | "website" | "linkedin" | "github" | "date" | "employer" | "job title" | "school" | "degree";

/** A fact in the draft that is in neither the master profile nor the user's answers. */
export type UngroundedItem = {
  kind: UngroundedKind;
  /** As the draft states it ("Hooli", "Oct 2020"). */
  value: string;
  /** Where in the draft, as a validation path (`sections.1.entries.0.organisation`, `header.email`). */
  path: string;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const dateLabel = (date: CvDate): string => (date.month ? `${MONTHS[date.month - 1]} ${date.year}` : String(date.year));
const dateKey = (date: CvDate): string => `${date.year}-${date.month ?? ""}`;

/** Text compared without case, spacing, a link's scheme or trailing punctuation. */
function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/^\s*https?:\/\//, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\s./,;:]+$/, "");
}

const HEADER_FIELDS = ["name", "email", "phone", "location", "website", "linkedin", "github"] as const satisfies readonly (keyof Cv["header"] & UngroundedKind)[];

/** A fact of the draft with where it sits, and the pool it is looked up in: its kind, or for a date its year and month. */
type Fact = UngroundedItem & { pool: string; year?: number };

/** The dates of an entry with a start and an end ("present" is not a date), as facts at `path`. */
function dateFacts(entry: { start?: CvDate; end?: CvDate | "present" }, path: string): Fact[] {
  return (["start", "end"] as const).flatMap((when) => {
    const date = entry[when];
    return date && date !== "present" ? [{ kind: "date" as const, value: dateLabel(date), path: `${path}.${when}`, pool: `date:${dateKey(date)}`, year: date.year }] : [];
  });
}

/** Every fact the grounding check looks at, in the order they appear in the CV. */
function factsOf(cv: Cv): Fact[] {
  const facts: Fact[] = [];
  for (const field of HEADER_FIELDS) {
    const value = cv.header[field];
    if (value) facts.push({ kind: field, value, path: `header.${field}`, pool: field });
  }
  cv.sections.forEach((section, s) => {
    if (section.kind === "experience" || section.kind === "education") {
      const [organisation, title] = section.kind === "experience" ? (["employer", "job title"] as const) : (["school", "degree"] as const);
      section.entries.forEach((entry, e) => {
        const at = `sections.${s}.entries.${e}`;
        facts.push({ kind: organisation, value: entry.organisation, path: `${at}.organisation`, pool: organisation });
        facts.push({ kind: title, value: entry.title, path: `${at}.title`, pool: title });
        facts.push(...dateFacts(entry, at));
      });
    }
    if (section.kind === "list") section.entries.forEach((entry, e) => facts.push(...dateFacts(entry, `sections.${s}.entries.${e}`)));
  });
  return facts;
}

/**
 * The facts a tailored CV may not state, because neither the master profile nor the user's answers to the run's
 * questions back them: the header's name and contact details, every date (year and month), and every employer, job
 * title, school and degree. Anything else in a draft (bullets, skills, summary, the title line) is tailoring's own
 * wording and is left to the agent's instructions. A fact is backed when the master profile states the same thing
 * (ignoring case, spacing and trailing punctuation), or an answer mentions it; a date is backed by an answer that
 * mentions its year. Returns the offending facts in the order they appear in the draft; empty when the draft is grounded.
 */
export function findUngroundedItems(draft: Cv, masterProfile: Cv, answers: readonly string[]): UngroundedItem[] {
  const known = new Set(factsOf(masterProfile).map((fact) => `${fact.pool}|${normalise(fact.value)}`));
  const answerText = answers.map(normalise).join("\n");
  return factsOf(draft)
    .filter((fact) => {
      if (fact.kind === "date") return !known.has(`${fact.pool}|${normalise(fact.value)}`) && !new RegExp(`\\b${fact.year}\\b`).test(answerText);
      return !known.has(`${fact.pool}|${normalise(fact.value)}`) && !answerText.includes(normalise(fact.value));
    })
    .map(({ kind, value, path }) => ({ kind, value, path }));
}

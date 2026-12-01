import { parseCv, type Cv, type CvDate, type CvEntry, type CvInput, type CvIssue, type CvListEntry, type CvSection } from "./schema";

/**
 * A CV as the editor holds it: every field is the text in its input, shaped like the CV so that a validation
 * issue's path (e.g. `sections.1.entries.0.start.year`) names the field that holds it.
 */
export type CvDraft = { header: HeaderDraft; sections: SectionDraft[] };

export type HeaderDraft = Record<keyof Cv["header"], string>;
/** `month` is "" (no month) or "1"–"12". */
export type DateDraft = { year: string; month: string };
export type EndDateDraft = DateDraft & { present: boolean };
export type EntryDraft = {
  organisation: string;
  location: string;
  title: string;
  start: DateDraft;
  end: EndDateDraft;
  bullets: string[];
};
export type ProjectDraft = { name: string; url: string; bullets: string[] };
/** `items` is comma-separated, as the CV prints it. */
export type SkillGroupDraft = { label: string; items: string };
export type ListEntryDraft = { title: string; subtitle: string; start: DateDraft; end: EndDateDraft; bullets: string[] };
export type LanguageDraft = { language: string; proficiency: string };

export type SectionDraft =
  | { kind: "summary"; heading: string; text: string }
  | { kind: "experience" | "education"; heading: string; entries: EntryDraft[] }
  | { kind: "projects"; heading: string; entries: ProjectDraft[] }
  | { kind: "skills"; heading: string; groups: SkillGroupDraft[] }
  | { kind: "list"; heading: string; entries: ListEntryDraft[] }
  | { kind: "languages"; heading: string; entries: LanguageDraft[] };

export type SectionKind = SectionDraft["kind"];

/** What the editor calls each kind of section. */
export const SECTION_LABELS: Record<SectionKind, string> = {
  summary: "Summary",
  experience: "Experience",
  education: "Education",
  projects: "Projects",
  skills: "Skills",
  list: "List",
  languages: "Languages",
};

/** A new section's heading: its label, except a list's, which the user names ("Certifications", "Awards", ...). */
const DEFAULT_HEADINGS: Record<SectionKind, string> = { ...SECTION_LABELS, list: "" };

/** Common proficiencies the editor suggests for a language; any other text is fine too. */
export const LANGUAGE_PROFICIENCIES = ["Native", "Fluent", "Professional", "Conversational", "Basic", "A1", "A2", "B1", "B2", "C1", "C2"];

/** The header's fields in form order. The first three are required; the rest are left out of the CV when blank. */
export const HEADER_FIELDS = ["name", "title", "email", "phone", "location", "website", "linkedin", "github"] as const;
const REQUIRED_HEADER_FIELDS: ReadonlySet<keyof HeaderDraft> = new Set(["name", "title", "email"]);

function dateDraft(date: CvDate | undefined): DateDraft {
  return { year: date ? String(date.year) : "", month: date?.month ? String(date.month) : "" };
}

function endDateDraft(end: CvDate | "present" | undefined): EndDateDraft {
  return end === "present" ? { year: "", month: "", present: true } : { ...dateDraft(end), present: false };
}

function entryDraft(entry: CvEntry): EntryDraft {
  return {
    organisation: entry.organisation,
    location: entry.location ?? "",
    title: entry.title,
    start: dateDraft(entry.start),
    end: endDateDraft(entry.end),
    bullets: [...entry.bullets],
  };
}

function listEntryDraft(entry: CvListEntry): ListEntryDraft {
  return {
    title: entry.title,
    subtitle: entry.subtitle ?? "",
    start: dateDraft(entry.start),
    end: endDateDraft(entry.end),
    bullets: [...entry.bullets],
  };
}

function sectionDraft(section: CvSection): SectionDraft {
  switch (section.kind) {
    case "summary":
      return { ...section };
    case "experience":
    case "education":
      return { kind: section.kind, heading: section.heading, entries: section.entries.map(entryDraft) };
    case "projects":
      return {
        kind: "projects",
        heading: section.heading,
        entries: section.entries.map((p) => ({ name: p.name, url: p.url ?? "", bullets: [...p.bullets] })),
      };
    case "skills":
      return { kind: "skills", heading: section.heading, groups: section.groups.map((g) => ({ label: g.label, items: g.items.join(", ") })) };
    case "list":
      return { kind: "list", heading: section.heading, entries: section.entries.map(listEntryDraft) };
    case "languages":
      return {
        kind: "languages",
        heading: section.heading,
        entries: section.entries.map((l) => ({ language: l.language, proficiency: l.proficiency ?? "" })),
      };
  }
}

/** A blank CV: an empty header and no sections, for a master profile not filled in yet. */
export function emptyDraft(): CvDraft {
  const header = Object.fromEntries(HEADER_FIELDS.map((field) => [field, ""])) as HeaderDraft;
  return { header, sections: [] };
}

/** The editable form of a stored CV. */
export function cvToDraft(cv: Cv): CvDraft {
  const header = Object.fromEntries(HEADER_FIELDS.map((field) => [field, cv.header[field] ?? ""])) as HeaderDraft;
  return { header, sections: cv.sections.map(sectionDraft) };
}

/** A blank optional field is left out rather than stored as "". */
function optional(value: string): string | undefined {
  return value.trim() ? value : undefined;
}

/** Whole-number years become numbers; anything else is passed on as typed, so validation reports it. */
function cvDate(date: DateDraft): CvDate | undefined {
  if (!date.year.trim() && !date.month) return undefined;
  const year = date.year.trim();
  return {
    year: (/^\d+$/.test(year) ? Number(year) : year) as number,
    ...(date.month ? { month: Number(date.month) } : {}),
  };
}

function cvEndDate(end: EndDateDraft): CvDate | "present" | undefined {
  return end.present ? "present" : cvDate(end);
}

function cvEntry(entry: EntryDraft) {
  const start = cvDate(entry.start);
  const end = cvEndDate(entry.end);
  return {
    organisation: entry.organisation,
    ...(optional(entry.location) && { location: entry.location }),
    title: entry.title,
    ...(start && { start }),
    ...(end && { end }),
    bullets: entry.bullets,
  };
}

function cvListEntry(entry: ListEntryDraft) {
  const start = cvDate(entry.start);
  const end = cvEndDate(entry.end);
  return {
    title: entry.title,
    ...(optional(entry.subtitle) && { subtitle: entry.subtitle }),
    ...(start && { start }),
    ...(end && { end }),
    bullets: entry.bullets,
  };
}

function cvSection(section: SectionDraft): CvInput["sections"][number] {
  switch (section.kind) {
    case "summary":
      return { ...section };
    case "experience":
    case "education":
      return { kind: section.kind, heading: section.heading, entries: section.entries.map(cvEntry) };
    case "projects":
      return {
        kind: "projects",
        heading: section.heading,
        entries: section.entries.map((p) => ({ name: p.name, ...(optional(p.url) && { url: p.url }), bullets: p.bullets })),
      };
    case "skills":
      return {
        kind: "skills",
        heading: section.heading,
        groups: section.groups.map((g) => ({
          label: g.label,
          items: g.items
            .split(",")
            .map((item) => item.trim())
            .filter(Boolean),
        })),
      };
    case "list":
      return { kind: "list", heading: section.heading, entries: section.entries.map(cvListEntry) };
    case "languages":
      return {
        kind: "languages",
        heading: section.heading,
        entries: section.entries.map((l) => ({ language: l.language, ...(optional(l.proficiency) && { proficiency: l.proficiency }) })),
      };
  }
}

/** The CV the draft describes, unvalidated: pass it to `parseCv` or a save. */
export function draftToCvInput(draft: CvDraft): CvInput {
  const header = Object.fromEntries(
    HEADER_FIELDS.flatMap((field) => {
      const value = draft.header[field];
      return REQUIRED_HEADER_FIELDS.has(field) || optional(value) ? [[field, value]] : [];
    }),
  ) as CvInput["header"];
  return { header, sections: draft.sections.map(cvSection) };
}

export type DraftCheck = {
  valid: boolean;
  issues: CvIssue[];
  /** The validated CV, or while the draft is invalid, its best-effort shape for the live preview. */
  cv: Cv;
};

/** Validate a draft with the CV schema (the same one the CLI uses). */
export function checkDraft(draft: CvDraft): DraftCheck {
  const input = draftToCvInput(draft);
  const result = parseCv(input);
  if (result.success) return { valid: true, issues: [], cv: result.cv };
  // Every field the preview reads is present: the draft fills in headings and bullets, and leaves out only blank optionals.
  return { valid: false, issues: result.issues, cv: input as Cv };
}

/** The issues reported for the field at `path` or inside it. */
export function issuesAt(issues: CvIssue[], path: string): CvIssue[] {
  return issues.filter((issue) => issue.path === path || issue.path.startsWith(`${path}.`));
}

/** An empty section of `kind` under its standard heading. */
export function newSection(kind: SectionKind): SectionDraft {
  const heading = DEFAULT_HEADINGS[kind];
  switch (kind) {
    case "summary":
      return { kind, heading, text: "" };
    case "experience":
    case "education":
    case "projects":
    case "list":
    case "languages":
      return { kind, heading, entries: [] };
    case "skills":
      return { kind, heading, groups: [] };
  }
}

/** A blank experience or education entry. */
export function newEntry(): EntryDraft {
  return { organisation: "", location: "", title: "", start: { year: "", month: "" }, end: { year: "", month: "", present: false }, bullets: [] };
}

/** A blank list entry. */
export function newListEntry(): ListEntryDraft {
  return { title: "", subtitle: "", start: { year: "", month: "" }, end: { year: "", month: "", present: false }, bullets: [] };
}

/** A blank language. */
export function newLanguage(): LanguageDraft {
  return { language: "", proficiency: "" };
}

/** A blank project. */
export function newProject(): ProjectDraft {
  return { name: "", url: "", bullets: [] };
}

/** A blank skill group. */
export function newSkillGroup(): SkillGroupDraft {
  return { label: "", items: "" };
}

/** A copy of `list` with the item at `from` moved to `to`; unchanged if either index is out of range. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  if (from < 0 || from >= list.length || to < 0 || to >= list.length) return [...list];
  const copy = [...list];
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item);
  return copy;
}

const ITEM_NAMES: Record<string, string> = { entries: "entry", groups: "group", bullets: "bullet" };
const ENTRY_NAMES: Partial<Record<SectionKind, string>> = { projects: "project", languages: "language" };
/** What the editor calls a section's entries: a projects section's entries are projects, a languages section's languages. */
function itemName(section: SectionDraft | undefined, key: string): string | undefined {
  return (key === "entries" && section && ENTRY_NAMES[section.kind]) || ITEM_NAMES[key];
}

/** A field path as the user would find it: "Experience › entry 3 › start › year". */
export function describePath(draft: CvDraft, path: string): string {
  if (!path) return "CV";
  const [root, ...rest] = path.split(".");
  const parts: string[] = [];
  let section: SectionDraft | undefined;
  if (root === "sections" && rest.length > 0) {
    const index = Number(rest.shift());
    section = draft.sections[index];
    parts.push(section?.heading.trim() || `Section ${index + 1}`);
  } else {
    parts.push(root === "header" ? "Header" : root);
  }
  for (let i = 0; i < rest.length; i++) {
    const item = itemName(section, rest[i]);
    if (item && /^\d+$/.test(rest[i + 1] ?? "")) {
      parts.push(`${item} ${Number(rest[i + 1]) + 1}`);
      i++;
    } else {
      parts.push(rest[i]);
    }
  }
  return parts.join(" › ");
}

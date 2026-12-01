import { formatDateRange } from "@/cv/harvard";
import type { Cv, CvDate } from "@/cv/schema";

/** An entry with a title row that ends in its dates: experience, education and list entries. */
type DatedEntry = { title: string; start?: CvDate; end?: CvDate | "present" };

export type SectionsCheck = {
  passed: boolean;
  /** The CV's section headings, in the order the CV lists them. */
  expected: string[];
  /** The headings found as their own line in the extracted text, in reading order. */
  found: string[];
};

export type ContactField = "name" | "email" | "phone" | "website" | "linkedin" | "github";

export type ContactCheck = {
  passed: boolean;
  /** Each contact detail the CV header has, and what a parser detects in the text (null: nothing found). */
  fields: { field: ContactField; expected: string; detected: string | null }[];
};

export type DatesCheck = {
  passed: boolean;
  /** Each entry's dates as the CV formats them ("Sep 2022 – Present", "2017 – 2021"). */
  expected: string[];
  /** Expected dates that do not appear in the text. */
  missing: string[];
  /** Dates in the text written in some other format ("09/2022", "2017-2021", "September 2022"). */
  inconsistent: string[];
};

export type TextCheck = {
  passed: boolean;
  /** Pieces of the CV (a bullet, a title, a skills line) that do not appear in the text. */
  missing: string[];
};

/** Whether text read back from a CV's PDF holds up for an applicant tracking system. */
export type StructureReport = {
  passed: boolean;
  sections: SectionsCheck;
  contact: ContactCheck;
  dates: DatesCheck;
  text: TextCheck;
  /** One plain-language line per failed check; empty when `passed`. */
  problems: string[];
};

function lines(text: string): string[] {
  return text.split("\n").map((line) => line.trim()).filter(Boolean);
}

function checkSections(cv: Cv, textLines: string[]): { check: SectionsCheck; problems: string[] } {
  const expected = cv.sections.map((s) => s.heading);
  const wanted = new Set(expected.map((h) => h.toLowerCase()));
  const found = textLines.filter((line) => wanted.has(line.toLowerCase()));
  const timesFound = (heading: string) => found.filter((f) => f.toLowerCase() === heading.toLowerCase()).length;
  const problems: string[] = [];
  for (const heading of new Set(expected)) {
    const times = timesFound(heading);
    if (times === 0) problems.push(`Section heading "${heading}" is not on a line of its own in the text.`);
    if (times > 1) problems.push(`"${heading}" reads as a heading ${times} times; an ATS may start a new section at each.`);
  }
  const inOrder = found.length === expected.length && found.every((f, i) => f.toLowerCase() === expected[i].toLowerCase());
  if (problems.length === 0 && !inOrder) {
    problems.push(`Sections read in the wrong order: ${found.join(", ")} (expected ${expected.join(", ")}).`);
  }
  return { check: { passed: problems.length === 0, expected, found }, problems };
}

const URL_TAIL = String.raw`(?:/[^\s•,;|]*)?`;
const DOMAIN = String.raw`(?:https?://)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}`;

/** How a parser finds each kind of contact detail, and how two values of it compare. */
const DETECTORS: Record<Exclude<ContactField, "name">, { pattern: RegExp; normalize: (value: string) => string }> = {
  email: { pattern: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, normalize: (v) => v.toLowerCase() },
  phone: { pattern: /\+?\d[\d ().-]{6,}\d/g, normalize: (v) => v.replace(/\D/g, "") },
  linkedin: { pattern: new RegExp(String.raw`(?:https?://)?(?:www\.)?linkedin\.com${URL_TAIL}`, "gi"), normalize: normalizeUrl },
  github: { pattern: new RegExp(String.raw`(?:https?://)?(?:www\.)?github\.com${URL_TAIL}`, "gi"), normalize: normalizeUrl },
  website: { pattern: new RegExp(String.raw`(?<![@\w.])${DOMAIN}${URL_TAIL}`, "gi"), normalize: normalizeUrl },
};

function normalizeUrl(value: string): string {
  return value.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/.]+$/, "");
}

function checkContact(cv: Cv, text: string, textLines: string[]): { check: ContactCheck; problems: string[] } {
  const { header } = cv;
  // A parser takes the name from the start of the text; the title may follow on the same line.
  const firstLine = textLines[0] ?? null;
  const name = firstLine?.startsWith(header.name) ? header.name : firstLine;
  const fields: ContactCheck["fields"] = [{ field: "name", expected: header.name, detected: name }];
  for (const field of ["email", "phone", "website", "linkedin", "github"] as const) {
    const expected = header[field];
    if (!expected) continue;
    const { pattern, normalize } = DETECTORS[field];
    const candidates = [...text.matchAll(pattern)].map((m) => m[0].replace(/[.)]+$/, ""));
    const detected = candidates.find((c) => normalize(c) === normalize(expected)) ?? candidates[0] ?? null;
    fields.push({ field, expected, detected });
  }
  const problems = fields.flatMap(({ field, expected, detected }) => {
    if (field === "name") {
      return detected === expected ? [] : [`The text should start with the name "${expected}", but starts with ${detected === null ? "nothing" : `"${detected}"`}.`];
    }
    if (detected === null) return [`No ${field} detected; expected "${expected}".`];
    const { normalize } = DETECTORS[field];
    return normalize(detected) === normalize(expected) ? [] : [`Detected ${field} "${detected}" instead of "${expected}".`];
  });
  return { check: { passed: problems.length === 0, fields }, problems };
}

const YEAR = String.raw`(?:19|20)\d{2}`;
/** Date spellings other than the CV's own "Sep 2022", "2022" and "Present". */
const OTHER_DATE_FORMATS = new RegExp(
  [
    String.raw`\b${YEAR}\s*[-—]\s*(?:${YEAR}|present|current|now)\b`, // year range without the en dash
    String.raw`\b\d{1,2}[/.-]${YEAR}\b`, // 09/2022
    String.raw`\b${YEAR}[/.-]\d{1,2}\b`, // 2022-09
    String.raw`\b(?:January|February|March|April|June|July|August|Sept?ember|Sept|October|November|December)\.?\s+${YEAR}\b`,
    String.raw`(?<=[–—-]\s*)(?:present|current|now|today|PRESENT|Current|Now|Today)\b`, // range end other than "Present"
  ].join("|"),
  "g",
);

/** Text without whitespace, so line wrapping (including after a hyphen) never counts as a difference. */
function squash(text: string): string {
  return text.replace(/\s+/g, "");
}

function datedEntries(cv: Cv): DatedEntry[] {
  return cv.sections
    .flatMap((section): DatedEntry[] =>
      section.kind === "experience" || section.kind === "education" || section.kind === "list" ? section.entries : [],
    )
    .filter((e) => formatDateRange(e.start, e.end));
}

/**
 * The lines where entries' dates sit: each entry's title row, which starts with the title and ends with the
 * right-aligned dates (a long title wraps below them). Only these are scanned for other date formats, so
 * wording in bullets ("now used by 40 teams") is not taken for a date.
 */
function entryDateLines(entries: DatedEntry[], textLines: string[]): string[] {
  const rows: string[] = [];
  let from = 2; // past the name and the CV's own title, which may equal an entry's title
  for (const entry of entries) {
    const titleStart = squash(entry.title).slice(0, 24);
    const at = textLines.findIndex((line, i) => i >= from && squash(line).startsWith(titleStart));
    if (at < 0) continue;
    rows.push(textLines[at]);
    from = at + 1;
  }
  return rows;
}

function checkDates(cv: Cv, text: string, textLines: string[]): { check: DatesCheck; problems: string[] } {
  const entries = datedEntries(cv);
  const expected = entries.map((e) => formatDateRange(e.start, e.end));
  const flat = text.replace(/\s+/g, " ");
  const missing = expected.filter((date) => !flat.includes(date));
  const dateLines = entryDateLines(entries, textLines).join("\n");
  const inconsistent = [...new Set([...dateLines.matchAll(OTHER_DATE_FORMATS)].map((m) => m[0]))];
  const problems = [
    ...missing.map((date) => `Date "${date}" is missing from the text.`),
    ...(inconsistent.length > 0
      ? [`Dates in another format than "Sep 2022 – Present": ${inconsistent.map((d) => `"${d}"`).join(", ")}.`]
      : []),
  ];
  return { check: { passed: problems.length === 0, expected, missing, inconsistent }, problems };
}

/** Every piece of text the CV renders, each as it should read back. */
function cvTextPieces(cv: Cv): string[] {
  const { header } = cv;
  const pieces = [header.name, header.title, header.location, header.email, header.phone, header.website, header.linkedin, header.github];
  for (const section of cv.sections) {
    pieces.push(section.heading);
    switch (section.kind) {
      case "summary":
        pieces.push(section.text);
        break;
      case "experience":
      case "education":
        for (const e of section.entries) pieces.push(e.organisation, e.location, e.title, ...e.bullets);
        break;
      case "projects":
        for (const p of section.entries) pieces.push(p.name, p.url, ...p.bullets);
        break;
      case "skills":
        for (const g of section.groups) pieces.push(`${g.label}: ${g.items.join(", ")}`);
        break;
      case "list":
        for (const e of section.entries) pieces.push(e.title, e.subtitle, ...e.bullets);
        break;
      case "languages":
        for (const l of section.entries) pieces.push(l.language, l.proficiency);
        break;
    }
  }
  return pieces.filter((p): p is string => Boolean(p));
}

function checkText(cv: Cv, text: string): { check: TextCheck; problems: string[] } {
  const squashed = squash(text);
  const missing = [...new Set(cvTextPieces(cv))].filter((piece) => !squashed.includes(squash(piece)));
  const problems = missing.map((piece) => `Text lost from the PDF: "${piece}".`);
  return { check: { passed: missing.length === 0, missing }, problems };
}

/**
 * Check text extracted from a CV's PDF against the CV it was rendered from, the way an applicant
 * tracking system would read it: sections in order, contact details detectable, dates in one
 * consistent format, and no text lost.
 */
export function checkStructure(cv: Cv, text: string): StructureReport {
  const textLines = lines(text);
  const sections = checkSections(cv, textLines);
  const contact = checkContact(cv, text, textLines);
  const dates = checkDates(cv, text, textLines);
  const lost = checkText(cv, text);
  const problems = [...sections.problems, ...contact.problems, ...dates.problems, ...lost.problems];
  return {
    passed: problems.length === 0,
    sections: sections.check,
    contact: contact.check,
    dates: dates.check,
    text: lost.check,
    problems,
  };
}

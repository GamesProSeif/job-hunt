import type { CvInput } from "@/cv/schema";

/**
 * Removing personal data from text that leaves the app by the user's hand (Copy diagnostics). Patterns catch what has
 * a recognisable shape (emails, phone numbers, URLs, tokens, home folders); names and the rest are caught only when
 * passed in as `personal`, since nothing tells a name apart from any other word.
 */

/** The parts of a name shorter than this are too likely to be ordinary words ("de", "Al") to remove everywhere. */
const MIN_NAME_PART = 3;

/** The personal details in CVs' headers (the master profile, CV versions): name and each part of it, email, phone, links, location. */
export function personalDetailsOf(cvs: readonly Pick<CvInput, "header">[]): string[] {
  const details = new Set<string>();
  for (const { header } of cvs) {
    for (const value of [header.name, header.email, header.phone, header.location, header.website, header.linkedin, header.github]) {
      if (value?.trim()) details.add(value.trim());
    }
    for (const part of header.name.split(/\s+/)) if (part.length >= MIN_NAME_PART) details.add(part);
  }
  return [...details];
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The value as a case-insensitive pattern, kept to whole words where it starts or ends with a letter or digit. */
function wordPattern(value: string): string {
  const escaped = escapeRegExp(value);
  return `${/^\w/.test(value) ? "\\b" : ""}${escaped}${/\w$/.test(value) ? "\\b" : ""}`;
}

const HOME_FOLDER = /[A-Za-z]:[\\/]Users[\\/][^\\/\r\n:]+|\/(?:home|Users)\/[^/\s]+/g;
const OAUTH_TOKEN_VALUE = /(CLAUDE_CODE_OAUTH_TOKEN["']?\s*[:=]\s*["']?)[^\s"',}]+/g;
const ANTHROPIC_TOKEN = /sk-ant-[\w-]+/g;
const URL = /\bhttps?:\/\/[^\s"'<>)\]]+/gi;
const LOCAL_URL = /^https?:\/\/(?:127\.0\.0\.1|localhost)(?:[:/]|$)/i;
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
/** A phone-shaped run of digits: an optional country code and area code, then groups split by spaces, dots or dashes. */
const PHONE = /(?<![\w.:/-])(?:\+\d{1,3}[\s.-]?)?(?:\(\d{1,4}\)[\s.-]?)?\d{2,4}(?:[\s.-]\d{2,4}){1,4}(?![\w:])|\+\d{8,15}\b/g;
const MIN_PHONE_DIGITS = 7;

/** `text` with personal data replaced by placeholders: the `personal` values given, and whatever matches the patterns above. */
export function redact(text: string, personal: readonly string[] = []): string {
  let result = text.replace(HOME_FOLDER, "~");
  const values = personal.filter((value) => value.trim()).sort((a, b) => b.length - a.length);
  if (values.length) result = result.replace(new RegExp(values.map(wordPattern).join("|"), "gi"), "[personal]");
  return result
    .replace(OAUTH_TOKEN_VALUE, "$1[token]")
    .replace(ANTHROPIC_TOKEN, "[token]")
    .replace(URL, (url) => {
      if (LOCAL_URL.test(url)) return url;
      // Punctuation that ends a sentence or introduces what follows is not part of the URL.
      return `[url]${/[.,;:!?]+$/.exec(url)?.[0] ?? ""}`;
    })
    .replace(EMAIL, "[email]")
    .replace(PHONE, (match) => (match.replace(/\D/g, "").length >= MIN_PHONE_DIGITS ? "[phone]" : match));
}

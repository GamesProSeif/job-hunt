import type { CoverLetter } from "./schema";

/** A number in the letter that none of the sources has. */
export type UngroundedNumber = {
  /** The number as the check reads it: digits only, without thousands separators ("1,200" is "1200"). */
  value: string;
  /** Where in the letter, as a validation path (`paragraphs.1`, `greeting`). */
  path: string;
};

// Digits only count when they start a number: "ES6", "Web3" and "v2.0" name things, they do not count anything.
const NUMBER = /(?<![A-Za-z\d.])\d+(?:,\d{3}(?!\d))*(?:\.\d+)?/g;

/** "1,200" is "1200" and "3.50" is "3.5", so a source and a letter that write a number differently still match. */
function canonical(number: string): string {
  const plain = number.replaceAll(",", "");
  return plain.includes(".") ? plain.replace(/0+$/, "").replace(/\.$/, "") : plain;
}

/** The numbers written as digits in `text` (years, percentages, counts, amounts), in order, as `canonical` writes them. */
export function numbersIn(text: string): string[] {
  return Array.from(text.matchAll(NUMBER), (match) => canonical(match[0]));
}

/** The letter's text by where it sits, in the order it is read. */
function parts({ recipient, greeting, paragraphs, signOff }: CoverLetter): { path: string; text: string }[] {
  return [
    ...(recipient.name ? [{ path: "recipient.name", text: recipient.name }] : []),
    { path: "recipient.company", text: recipient.company },
    { path: "greeting", text: greeting },
    ...paragraphs.map((text, i) => ({ path: `paragraphs.${i}`, text })),
    { path: "signOff", text: signOff },
  ];
}

/**
 * The numbers a cover letter states that no source backs. `sources` are the texts a number may come from: the master
 * profile, the application's CV version, the job description and the user's answers to the run's questions. A number
 * is backed when a source has the same number, whole (20 is not backed by 2020). Returns each offending number once per
 * place in the letter, in reading order; empty when the letter is grounded. Numbers written as words are not checked.
 */
export function findUngroundedNumbers(letter: CoverLetter, sources: readonly string[]): UngroundedNumber[] {
  const known = new Set(sources.flatMap(numbersIn));
  return parts(letter).flatMap(({ path, text }) => [...new Set(numbersIn(text))].filter((value) => !known.has(value)).map((value) => ({ value, path })));
}

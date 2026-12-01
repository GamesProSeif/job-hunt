import { escapeHtml, harvardHeader } from "@/cv/harvard";
import type { Cv } from "@/cv/schema";
import type { CoverLetter } from "./schema";

/** Everything printed on a cover letter: who it is from, its date, and its content. */
export type PrintableCoverLetter = {
  /** The header of the CV it goes with (see `coverLetterSender`). */
  sender: Cv["header"];
  /** ISO date, e.g. "2026-11-30": the date applied. */
  date: string;
  letter: CoverLetter;
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-11-30" → "30 November 2026". */
export function formatLetterDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

const paragraph = (text: string, className?: string) =>
  `<p${className ? ` class="${className}"` : ""}>${escapeHtml(text)}</p>`;

/** The letter's body markup: the CV's header, then date, recipient, greeting, paragraphs and sign-off. Pair with `coverLetterCss`. */
export function coverLetterMarkup({ sender, date, letter }: PrintableCoverLetter): string {
  const { recipient } = letter;
  const recipientLines = [recipient.name, recipient.company].filter((line): line is string => Boolean(line));
  return [
    `<main class="cv letter">`,
    harvardHeader(sender),
    paragraph(formatLetterDate(date), "date"),
    `<div class="recipient">${recipientLines.map((line) => paragraph(line)).join("")}</div>`,
    paragraph(letter.greeting, "greeting"),
    letter.paragraphs.map((text) => paragraph(text, "body")).join(""),
    `<div class="sign-off">${paragraph(letter.signOff)}${paragraph(sender.name, "strong")}</div>`,
    `</main>`,
  ].join("");
}

/** Spacing for the letter's parts only: type (Carlito, 10pt) and the header come from `harvardCss`, so it reads like the CV. */
export const coverLetterCss = /* css */ `
.letter .date { margin-top: 18pt; }
.letter .recipient { margin-top: 12pt; }
.letter .greeting { margin-top: 14pt; }
.letter .body { margin-top: 8pt; }
.letter .sign-off { margin-top: 14pt; break-inside: avoid; }
.letter .sign-off .strong { margin-top: 18pt; }
`;

/** "Jane Doe - Cover Letter - Acme.pdf", without characters a file name cannot hold. */
export function coverLetterPdfFileName(sender: Cv["header"], company: string): string {
  const safe = (text: string) => text.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
  return `${safe(sender.name)} - Cover Letter - ${safe(company)}.pdf`;
}

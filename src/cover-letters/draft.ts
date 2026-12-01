import type { CoverLetter, CoverLetterInput } from "./schema";

/** A cover letter as the editor holds it: every field is the text in its input; a blank recipient name means none. */
export type CoverLetterDraft = {
  recipient: { name: string; company: string };
  greeting: string;
  paragraphs: string[];
  signOff: string;
};

/** A new letter to `company`, with one empty paragraph to write. */
export function starterCoverLetter(company: string): CoverLetterDraft {
  return { recipient: { name: "", company }, greeting: "Dear Hiring Manager,", paragraphs: [""], signOff: "Kind regards," };
}

/** The editable form of a stored letter. */
export function coverLetterToDraft(letter: CoverLetter): CoverLetterDraft {
  return { ...letter, recipient: { name: letter.recipient.name ?? "", company: letter.recipient.company }, paragraphs: [...letter.paragraphs] };
}

/** What the editor sends to be validated and saved; a blank recipient name is left out. */
export function draftToCoverLetterInput(draft: CoverLetterDraft): CoverLetterInput {
  const { name, company } = draft.recipient;
  return { ...draft, recipient: name.trim() ? { name, company } : { company } };
}

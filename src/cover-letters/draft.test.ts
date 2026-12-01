import { describe, expect, it } from "vitest";
import { coverLetterToDraft, draftToCoverLetterInput, starterCoverLetter } from "./draft";
import { parseCoverLetter } from "./schema";

describe("a cover letter as the editor holds it", () => {
  it("starts a new letter addressed to the application's company, with one empty paragraph to write", () => {
    expect(starterCoverLetter("Acme")).toEqual({
      recipient: { name: "", company: "Acme" },
      greeting: "Dear Hiring Manager,",
      paragraphs: [""],
      signOff: "Kind regards,",
    });
  });

  it("leaves out a blank recipient name, so the letter is addressed to the company alone", () => {
    const draft = { ...starterCoverLetter("Acme"), recipient: { name: "  ", company: "Acme" }, paragraphs: ["Hello."] };
    const parsed = parseCoverLetter(draftToCoverLetterInput(draft));
    expect(parsed).toEqual({ success: true, letter: { ...draft, recipient: { company: "Acme" } } });
  });

  it("round-trips a stored letter", () => {
    const letter = { recipient: { name: "Jane", company: "Acme" }, greeting: "Dear Jane,", paragraphs: ["One.", "Two."], signOff: "Best," };
    expect(draftToCoverLetterInput(coverLetterToDraft(letter))).toEqual(letter);
    expect(coverLetterToDraft({ ...letter, recipient: { company: "Acme" } }).recipient).toEqual({ name: "", company: "Acme" });
  });
});

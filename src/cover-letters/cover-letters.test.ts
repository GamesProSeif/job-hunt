import { beforeEach, describe, expect, it } from "vitest";
import { createSampleCvVersion } from "@/cv/test-fixtures";
import { openDb, type Db } from "@/db/client";
import { createCvVersion } from "@/cv/versions";
import { ApplicationNotFoundError, createApplication, getApplication, type ApplicationInput } from "@/applications/applications";
import {
  CoverLetterExistsError,
  CoverLetterValidationError,
  coverLetterSender,
  printableCoverLetter,
  getCoverLetter,
  NoCvForCoverLetterError,
  saveCoverLetter,
} from "./cover-letters";
import type { CoverLetterInput } from "./schema";

let db: Db;
beforeEach(() => {
  db = openDb(":memory:");
  createSampleCvVersion(db);
});

const acme: ApplicationInput = {
  company: "Acme",
  position: "AI Engineer",
  channel: "Wellfound",
  appliedOn: "2026-11-30",
  cvVersionId: 1,
};

const letter: CoverLetterInput = {
  recipient: { name: "Jane Doe", company: "Acme" },
  greeting: "Dear Jane,",
  paragraphs: ["I build LLM applications.", "I would like to build them at Acme."],
  signOff: "Kind regards,",
};

describe("saving a cover letter for an application", () => {
  it("stores the letter and reads it back by application", () => {
    const { id } = createApplication(db, acme);

    saveCoverLetter(db, id, letter);

    expect(getCoverLetter(db, id)?.letter).toEqual(letter);
  });

  it("has no cover letter until one is saved", () => {
    const { id } = createApplication(db, acme);
    expect(getCoverLetter(db, id)).toBeUndefined();
  });

  it("refuses a letter for an application that does not exist", () => {
    expect(() => saveCoverLetter(db, 99, letter)).toThrow(ApplicationNotFoundError);
  });
});

describe("validating a cover letter", () => {
  it("names each invalid field by its path and saves nothing", () => {
    const { id } = createApplication(db, acme);
    const invalid = { ...letter, recipient: { company: " " }, paragraphs: ["First.", ""] };

    expect(() => saveCoverLetter(db, id, invalid)).toThrow(
      expect.objectContaining({
        issues: [
          { path: "recipient.company", message: "Required" },
          { path: "paragraphs.1", message: "Required" },
        ],
      }),
    );
    expect(() => saveCoverLetter(db, id, invalid)).toThrow(CoverLetterValidationError);
    expect(getCoverLetter(db, id)).toBeUndefined();
  });

  it("needs at least one paragraph", () => {
    const { id } = createApplication(db, acme);
    expect(() => saveCoverLetter(db, id, { ...letter, paragraphs: [] })).toThrow(/paragraphs: Write at least one paragraph/);
  });

  it("trims text", () => {
    const { id } = createApplication(db, acme);
    saveCoverLetter(db, id, { ...letter, greeting: "  Dear Jane,  " });
    expect(getCoverLetter(db, id)?.letter.greeting).toBe("Dear Jane,");
  });
});

describe("replacing a cover letter", () => {
  it("replaces the application's letter by default", () => {
    const { id } = createApplication(db, acme);
    saveCoverLetter(db, id, letter);

    saveCoverLetter(db, id, { ...letter, greeting: "Dear Acme team," });

    expect(getCoverLetter(db, id)?.letter.greeting).toBe("Dear Acme team,");
  });

  it("keeps the existing letter when asked not to replace it", () => {
    const { id } = createApplication(db, acme);
    saveCoverLetter(db, id, letter);

    expect(() => saveCoverLetter(db, id, { ...letter, greeting: "Hi," }, { replace: false })).toThrow(CoverLetterExistsError);
    expect(getCoverLetter(db, id)?.letter.greeting).toBe("Dear Jane,");
  });
});

describe("the letter's sender", () => {
  const otherHeader = { name: "Jane D.", title: "AI Engineer", email: "other@example.com", phone: "+1 555" };

  it("takes the name and contact details from the application's CV version", () => {
    const tailored = createCvVersion(db, { name: "CV 4.1", cv: { header: otherHeader, sections: [] } });
    const { id } = createApplication(db, { ...acme, cvVersionId: tailored.id });

    expect(coverLetterSender(db, getApplication(db, id)!)).toEqual(otherHeader);
  });

  it("falls back to the newest CV version when the application has none", () => {
    createCvVersion(db, { name: "CV 4.1", cv: { header: otherHeader, sections: [] } });
    const { id } = createApplication(db, { ...acme, cvVersionId: null });

    expect(coverLetterSender(db, getApplication(db, id)!)).toEqual(otherHeader);
  });
  it("cannot be found when there are no CV versions at all", () => {
    const empty = openDb(":memory:");
    const { id } = createApplication(empty, { ...acme, cvVersionId: null });
    expect(() => coverLetterSender(empty, getApplication(empty, id)!)).toThrow(NoCvForCoverLetterError);
  });
});

describe("an application's printable cover letter", () => {
  it("puts the saved letter under the CV's header, dated the day applied", () => {
    const { id } = createApplication(db, acme);
    saveCoverLetter(db, id, letter);

    const printable = printableCoverLetter(db, id);

    expect(printable).toEqual({
      sender: expect.objectContaining({ name: "Jane Doe" }),
      date: "2026-11-30",
      letter,
    });
  });

  it("is undefined for an application without a letter, or no application", () => {
    const { id } = createApplication(db, acme);
    expect(printableCoverLetter(db, id)).toBeUndefined();
    expect(printableCoverLetter(db, 99)).toBeUndefined();
  });
});

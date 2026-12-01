import { describe, expect, it } from "vitest";
import { parseCv } from "./schema";

const minimalCv = {
  header: {
    name: "Ada Lovelace",
    title: "Engineer",
    email: "ada@example.com",
    location: "London, UK",
  },
  sections: [
    {
      kind: "experience",
      heading: "Experience",
      entries: [
        {
          organisation: "Analytical Engines Ltd",
          location: "London, UK",
          title: "Programmer",
          start: { year: 2019, month: 9 },
          end: "present",
          bullets: ["Wrote the first program"],
        },
      ],
    },
  ],
};

describe("parseCv", () => {
  it("accepts a valid CV", () => {
    const result = parseCv(minimalCv);
    expect(result.success).toBe(true);
  });

  it("rejects a CV whose email is invalid, naming the field path", () => {
    const result = parseCv({ ...minimalCv, header: { ...minimalCv.header, email: "nope" } });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.issues.map((i) => i.path)).toContain("header.email");
    }
  });

  it("rejects a month outside 1-12", () => {
    const bad = structuredClone(minimalCv);
    bad.sections[0].entries[0].start.month = 13;
    const result = parseCv(bad);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.issues.map((i) => i.path)).toContain("sections.0.entries.0.start.month");
    }
  });

  it("explains blank fields, bad years and bad emails in plain words", () => {
    const result = parseCv({
      ...minimalCv,
      header: { ...minimalCv.header, name: " ", email: "ada" },
      sections: [{ ...minimalCv.sections[0], entries: [{ ...minimalCv.sections[0].entries[0], start: { year: "20x9" } }] }],
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.issues).toEqual([
        { path: "header.name", message: "Required" },
        { path: "header.email", message: "Enter an email address" },
        { path: "sections.0.entries.0.start.year", message: "Enter a year, e.g. 2024" },
      ]);
    }
  });
});

describe("list and languages sections", () => {
  const withSections = (...sections: unknown[]) => ({ ...minimalCv, sections });
  const certifications = {
    kind: "list",
    heading: "Certifications",
    entries: [
      { title: "AWS Certified Developer", subtitle: "Amazon Web Services", start: { year: 2024, month: 3 }, bullets: [] },
      { title: "Volunteer mentor", start: { year: 2023 }, end: "present", bullets: ["Mentor two students a term"] },
    ],
  };
  const languages = {
    kind: "languages",
    entries: [{ language: "English", proficiency: "Native" }, { language: "Arabic" }],
  };

  it("accepts a list section with a single date and a range to present, and a languages section with and without proficiencies", () => {
    const result = parseCv(withSections(certifications, languages));
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.cv.sections[1]).toEqual({ ...languages, heading: "Languages" });
    }
  });

  it("rejects a list entry with no title, a list with an empty heading and a language with no name, by dotted path", () => {
    const result = parseCv(
      withSections(
        { ...certifications, entries: [{ subtitle: "Somewhere", bullets: [] }] },
        { ...certifications, heading: "" },
        { kind: "languages", entries: [{ proficiency: "Fluent" }] },
      ),
    );
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.issues.map((i) => i.path)).toEqual(["sections.0.entries.0.title", "sections.1.heading", "sections.2.entries.0.language"]);
    }
  });
});

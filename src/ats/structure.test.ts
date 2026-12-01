import { describe, expect, it } from "vitest";
import { cvSchema, type Cv } from "@/cv/schema";
import { checkStructure } from "./structure";

const cv: Cv = cvSchema.parse({
  header: {
    name: "Ada Lovelace",
    title: "Full-Stack Engineer",
    email: "ada@example.com",
    phone: "+44 20 7946 0958",
    location: "London, UK",
    linkedin: "linkedin.com/in/ada",
    github: "github.com/ada",
  },
  sections: [
    { kind: "summary", text: "Engineer building LLM applications with Python and TypeScript." },
    {
      kind: "experience",
      entries: [
        {
          organisation: "Analytical Engines",
          location: "Remote",
          title: "Software Engineer",
          start: { year: 2022, month: 9 },
          end: "present",
          bullets: ["Cut report generation from 2 days to 10 minutes with an LLM pipeline"],
        },
      ],
    },
    {
      kind: "education",
      entries: [{ organisation: "University of London", title: "BSc Mathematics", start: { year: 2017 }, end: { year: 2021 } }],
    },
    { kind: "skills", groups: [{ label: "Languages", items: ["Python", "TypeScript"] }] },
  ],
});

/** What a PDF text extractor reads back from a correctly rendered `cv` (worked out by hand). */
const goodText = [
  "Ada Lovelace",
  "Full-Stack Engineer",
  "ada@example.com • +44 20 7946 0958 • London, UK • linkedin.com/in/ada • github.com/ada",
  "Summary",
  "Engineer building LLM applications with Python and",
  "TypeScript.",
  "Experience",
  "Analytical Engines Remote",
  "Software Engineer Sep 2022 – Present",
  "• Cut report generation from 2 days to 10 minutes with an LLM pipeline",
  "Education",
  "University of London",
  "BSc Mathematics 2017 – 2021",
  "Skills",
  "Languages: Python, TypeScript",
].join("\n");

function replaceLine(text: string, from: string, to: string): string {
  expect(text).toContain(from);
  return text.replace(from, to);
}

describe("checkStructure on a CV that reads back correctly", () => {
  const report = checkStructure(cv, goodText);

  it("passes with no problems", () => {
    expect(report.problems).toEqual([]);
    expect(report.passed).toBe(true);
  });

  it("finds every section heading in order", () => {
    expect(report.sections).toEqual({
      passed: true,
      expected: ["Summary", "Experience", "Education", "Skills"],
      found: ["Summary", "Experience", "Education", "Skills"],
    });
  });

  it("detects the name and every contact detail in the header", () => {
    expect(report.contact).toEqual({
      passed: true,
      fields: [
        { field: "name", expected: "Ada Lovelace", detected: "Ada Lovelace" },
        { field: "email", expected: "ada@example.com", detected: "ada@example.com" },
        { field: "phone", expected: "+44 20 7946 0958", detected: "+44 20 7946 0958" },
        { field: "linkedin", expected: "linkedin.com/in/ada", detected: "linkedin.com/in/ada" },
        { field: "github", expected: "github.com/ada", detected: "github.com/ada" },
      ],
    });
  });

  it("finds every date range in the CV's one date format", () => {
    expect(report.dates).toEqual({
      passed: true,
      expected: ["Sep 2022 – Present", "2017 – 2021"],
      missing: [],
      inconsistent: [],
    });
  });

  it("finds all of the CV's text, however the lines wrap", () => {
    expect(report.text).toEqual({ passed: true, missing: [] });
    const rewrapped = replaceLine(goodText, "with an LLM pipeline", "with an LLM\npipeline");
    expect(checkStructure(cv, rewrapped).text.passed).toBe(true);
  });

  it("ignores date-like wording in bullets, which an ATS does not read as entry dates", () => {
    const bullet = "Cut report generation from 2 days to 10 minutes with an LLM pipeline";
    const wordy = "Shipped a reporting tool, now used by 40 teams; grew users 2019-2021";
    const withWordyBullet = cvSchema.parse({
      ...cv,
      sections: cv.sections.map((s) => (s.kind === "experience" ? { ...s, entries: [{ ...s.entries[0], bullets: [wordy] }] } : s)),
    });
    const report = checkStructure(withWordyBullet, replaceLine(goodText, bullet, wordy));
    expect(report.dates.inconsistent).toEqual([]);
    expect(report.passed).toBe(true);
  });

  it("detects the name when the extractor puts the title on the same line", () => {
    const report = checkStructure(cv, replaceLine(goodText, "Ada Lovelace\nFull-Stack", "Ada Lovelace Full-Stack"));
    expect(report.contact.fields[0]).toEqual({ field: "name", expected: "Ada Lovelace", detected: "Ada Lovelace" });
    expect(report.passed).toBe(true);
  });
});

describe("checkStructure on a deliberately broken CV", () => {
  it("fails when sections come out of order", () => {
    const text = goodText
      .replace("Education\nUniversity of London\nBSc Mathematics 2017 – 2021\n", "")
      .replace("Summary\n", "Education\nUniversity of London\nBSc Mathematics 2017 – 2021\nSummary\n");
    const report = checkStructure(cv, text);
    expect(report.passed).toBe(false);
    expect(report.sections.found).toEqual(["Education", "Summary", "Experience", "Skills"]);
    expect(report.problems).toContainEqual(expect.stringMatching(/order/i));
  });

  it("fails when a section heading is missing", () => {
    const report = checkStructure(cv, replaceLine(goodText, "\nSkills\n", "\n"));
    expect(report.sections.passed).toBe(false);
    expect(report.problems).toContainEqual(expect.stringContaining('"Skills"'));
  });

  it("fails when a heading's word also reads as a heading elsewhere, saying so rather than blaming the order", () => {
    const report = checkStructure(cv, replaceLine(goodText, "Analytical Engines Remote\n", "Analytical Engines Remote\nSkills\n"));
    expect(report.sections.passed).toBe(false);
    expect(report.problems).toEqual([expect.stringContaining('"Skills" reads as a heading 2 times')]);
  });

  it("fails when the email cannot be detected, e.g. split by the layout", () => {
    const report = checkStructure(cv, replaceLine(goodText, "ada@example.com •", "ada@\nexample.com •"));
    expect(report.passed).toBe(false);
    expect(report.contact.fields).toContainEqual({ field: "email", expected: "ada@example.com", detected: null });
    expect(report.problems).toContainEqual(expect.stringMatching(/email/i));
  });

  it("fails when a different phone number or no name comes first", () => {
    const text = replaceLine(replaceLine(goodText, "Ada Lovelace\n", ""), "+44 20 7946 0958", "+44 20 7946 0000");
    const report = checkStructure(cv, text);
    expect(report.contact.fields).toContainEqual({ field: "name", expected: "Ada Lovelace", detected: "Full-Stack Engineer" });
    expect(report.contact.fields).toContainEqual({ field: "phone", expected: "+44 20 7946 0958", detected: "+44 20 7946 0000" });
    expect(report.problems).toContainEqual(expect.stringMatching(/name/i));
    expect(report.problems).toContainEqual(expect.stringMatching(/phone/i));
  });

  it("fails when dates come out in another format", () => {
    const text = replaceLine(replaceLine(goodText, "Sep 2022 – Present", "09/2022 – present"), "2017 – 2021", "2017-2021");
    const report = checkStructure(cv, text);
    expect(report.dates).toEqual({
      passed: false,
      expected: ["Sep 2022 – Present", "2017 – 2021"],
      missing: ["Sep 2022 – Present", "2017 – 2021"],
      inconsistent: ["09/2022", "present", "2017-2021"],
    });
    expect(report.problems).toContainEqual(expect.stringContaining("09/2022"));
  });

  it("fails when text is lost, naming what is missing", () => {
    const text = replaceLine(
      replaceLine(goodText, "• Cut report generation from 2 days to 10 minutes with an LLM pipeline\n", ""),
      "Python, TypeScript",
      "Python",
    );
    const report = checkStructure(cv, text);
    expect(report.passed).toBe(false);
    expect(report.text.missing).toEqual(["Cut report generation from 2 days to 10 minutes with an LLM pipeline", "Languages: Python, TypeScript"]);
    expect(report.problems).toContainEqual(expect.stringContaining("Cut report generation"));
  });

  it("flags month names written out in full", () => {
    const report = checkStructure(cv, replaceLine(goodText, "Sep 2022", "September 2022"));
    expect(report.dates.inconsistent).toEqual(["September 2022"]);
  });
});

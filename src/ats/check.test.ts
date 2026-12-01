import { afterAll, describe, expect, it } from "vitest";
import { renderCvHtml } from "@/cv/render-html";
import { closePdfRenderer, renderPdf } from "@/cv/render-pdf";
import { cvSchema } from "@/cv/schema";
import { sampleCv, twoPageCv } from "@/cv/test-fixtures";
import { checkCv, checkCvPdf } from "./check";
import { checkStructure } from "./structure";

const cv = cvSchema.parse(sampleCv);

afterAll(closePdfRenderer);

describe("checkCv on the sample CV", () => {
  it("passes the structural check on its own PDF", async () => {
    const report = await checkCv(cv, 1);
    expect(report.structure.problems).toEqual([]);
    expect(report.passed).toBe(true);
    expect(report.pageCount).toBe(1);
    expect(report.keywords).toBeNull();
    expect(report.text.startsWith("Jane Doe")).toBe(true);
  });

  it("scores keywords against a job description using the PDF's text", async () => {
    const report = await checkCv(cv, 1, "Full-Stack Engineer: Python, Next.js, Postgres and Kubernetes.");
    expect(report.keywords).toEqual({
      score: 60,
      matched: [
        { term: "Full-Stack", category: "role" },
        { term: "Python", category: "tool" },
        { term: "Next.js", category: "tool" },
      ],
      missing: [
        { term: "PostgreSQL", category: "tool" },
        { term: "Kubernetes", category: "tool" },
      ],
    });
  });
});

describe("checkCv against the page limit", () => {
  const long = cvSchema.parse(twoPageCv);

  it("passes a two-page CV when the limit is two pages", async () => {
    const report = await checkCv(long, 2);
    expect(report).toMatchObject({ passed: true, pageCount: 2, pageLimit: 2, problems: [] });
  });

  it("fails the same CV when the limit is one page, saying so in plain words", async () => {
    const report = await checkCv(long, 1);
    expect(report.structure.passed).toBe(true);
    expect(report).toMatchObject({ passed: false, pageCount: 2, pageLimit: 1 });
    expect(report.problems).toEqual(["The CV runs to 2 pages; the page limit is 1 page."]);
  });
});

describe("checkCvPdf on a deliberately broken PDF", () => {
  it("reports sections out of order, an undetectable email and lost text", async () => {
    // A layout an ATS chokes on: skills pulled to the top of the page and the email drawn as a picture of text.
    const html = renderCvHtml(cv)
      .replace("</style>", ".cv { display: flex; flex-direction: column; } .cv .skills { order: -1; } .contact a[href^='mailto:'] { display: none; }</style>");
    const { pdf } = await renderPdf(html);
    const report = await checkCvPdf(cv, pdf, 1);

    expect(report.passed).toBe(false);
    expect(report.problems).toEqual(report.structure.problems);
    expect(report.structure.sections.found).toEqual(["Skills", "Summary", "Experience", "Education", "Projects"]);
    expect(report.structure.contact.fields).toContainEqual({ field: "email", expected: "jane.doe@example.com", detected: null });
    expect(report.structure.text.missing).toEqual(["jane.doe@example.com"]);
  });
});

describe("checkCv on a CV with list and languages sections", () => {
  const withExtras = cvSchema.parse({
    ...sampleCv,
    sections: [
      ...sampleCv.sections,
      {
        kind: "list",
        heading: "Certifications",
        entries: [
          { title: "AWS Certified Developer", subtitle: "Amazon Web Services", start: { year: 2024, month: 3 }, bullets: [] },
          { title: "Volunteer mentor", subtitle: "Code Club", start: { year: 2023 }, end: "present", bullets: ["Mentor two students a term"] },
        ],
      },
      { kind: "languages", entries: [{ language: "English", proficiency: "Native" }, { language: "Arabic", proficiency: "Fluent" }] },
    ],
  });

  it("passes the structural check, with their headings in order and their dates found", async () => {
    const report = await checkCv(withExtras, 1);
    expect(report.structure.problems).toEqual([]);
    expect(report.structure.sections.found).toEqual(["Summary", "Experience", "Education", "Projects", "Skills", "Certifications", "Languages"]);
    expect(report.structure.dates.expected).toEqual(expect.arrayContaining(["Mar 2024", "2023 – Present"]));
  });

  it("reports a lost list bullet or language as text lost", async () => {
    const { text } = await checkCv(withExtras, 1);
    expect(text).toContain("Mentor two students a term");
    expect(text).toContain("Arabic (Fluent)");
    const report = checkStructure(withExtras, text.replace("Mentor two students a term", "").replace("Arabic (Fluent)", ""));
    expect(report.text.missing).toEqual(["Mentor two students a term", "Arabic", "Fluent"]);
  });
});

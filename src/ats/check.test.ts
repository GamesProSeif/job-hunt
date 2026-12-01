import { afterAll, describe, expect, it } from "vitest";
import { renderCvHtml } from "@/cv/render-html";
import { closePdfRenderer, renderPdf } from "@/cv/render-pdf";
import { cvSchema } from "@/cv/schema";
import { sampleCv } from "@/cv/test-fixtures";
import { checkCv, checkCvPdf } from "./check";

const cv = cvSchema.parse(sampleCv);

afterAll(closePdfRenderer);

describe("checkCv on the sample CV", () => {
  it("passes the structural check on its own PDF", async () => {
    const report = await checkCv(cv);
    expect(report.structure.problems).toEqual([]);
    expect(report.passed).toBe(true);
    expect(report.pageCount).toBe(1);
    expect(report.keywords).toBeNull();
    expect(report.text.startsWith("Jane Doe")).toBe(true);
  });

  it("scores keywords against a job description using the PDF's text", async () => {
    const report = await checkCv(cv, "Full-Stack Engineer: Python, Next.js, Postgres and Kubernetes.");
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

describe("checkCvPdf on a deliberately broken PDF", () => {
  it("reports sections out of order, an undetectable email and lost text", async () => {
    // A layout an ATS chokes on: skills pulled to the top of the page and the email drawn as a picture of text.
    const html = renderCvHtml(cv)
      .replace("</style>", ".cv { display: flex; flex-direction: column; } .cv .skills { order: -1; } .contact a[href^='mailto:'] { display: none; }</style>");
    const { pdf } = await renderPdf(html);
    const report = await checkCvPdf(cv, pdf);

    expect(report.passed).toBe(false);
    expect(report.structure.sections.found).toEqual(["Skills", "Summary", "Experience", "Education", "Projects"]);
    expect(report.structure.contact.fields).toContainEqual({ field: "email", expected: "jane.doe@example.com", detected: null });
    expect(report.structure.text.missing).toEqual(["jane.doe@example.com"]);
  });
});

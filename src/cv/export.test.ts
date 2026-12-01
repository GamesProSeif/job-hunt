import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSampleCvVersion } from "@/cv/test-fixtures";
import { extractText, getDocumentProxy } from "unpdf";
import { openDb } from "@/db/client";
import { renderCvHtml } from "./render-html";
import { closePdfRenderer, renderPdf } from "./render-pdf";
import type { Cv } from "./schema";

async function pdfText(pdf: Uint8Array): Promise<string> {
  const doc = await getDocumentProxy(new Uint8Array(pdf));
  const { text } = await extractText(doc, { mergePages: true });
  return text;
}

describe("rendering a CV version end to end", () => {
  let html: string;
  let pdf: Uint8Array;
  let pageCount: number;
  let text: string;

  beforeAll(async () => {
    const version = createSampleCvVersion(openDb(":memory:"));
    html = renderCvHtml(version.cv);
    ({ pdf, pageCount } = await renderPdf(html));
    text = await pdfText(pdf);
  });

  afterAll(closePdfRenderer);

  it("renders the Harvard header and standard section headings in the HTML", () => {
    expect(html).toContain("Jane Doe");
    expect(html).toContain("Full-Stack Engineer | Web Platforms &amp; Data Pipelines");
    for (const heading of ["Summary", "Experience", "Education", "Projects", "Skills"]) {
      expect(html).toContain(`>${heading}</h2>`);
    }
    expect(html).not.toMatch(/<table|<textarea/i);
  });

  it("exports a one-page A4 PDF", async () => {
    expect(pageCount).toBe(1);
    const page = await (await getDocumentProxy(new Uint8Array(pdf))).getPage(1);
    const [, , width, height] = page.view;
    expect(Math.round(width)).toBe(595);
    expect(Math.round(height)).toBe(842);
  });

  it("puts selectable text in the PDF with sections in order and contact details in the body", () => {
    const order = ["Jane Doe", "jane.doe@example.com", "+1 555 010 0199", "Summary", "Experience", "Education", "Projects", "Skills"]
      .map((needle) => text.indexOf(needle));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(text).toContain("Sep 2025 – Present");
  });

  it("keeps each entry's bullets with the entry in the PDF text, so ATS parsers read them in place", () => {
    const entry = text.indexOf("Senior Software Engineer");
    const bullet = text.indexOf("Lead the checkout team");
    const nextEntry = text.indexOf("Teaching Assistant (Computer Science Department)");
    expect(entry).toBeLessThan(bullet);
    expect(bullet).toBeLessThan(nextEntry);
    expect(text).toContain("Senior Software Engineer");
  });

  it("embeds the Carlito font", () => {
    const raw = Buffer.from(pdf).toString("latin1");
    expect(raw).toMatch(/\/BaseFont\s*\/[A-Z]{6}\+Carlito/);
    expect(raw).toMatch(/\/FontFile2/);
  });

  it("has no page header or footer: the text starts with the name and ends with the last skill", () => {
    expect(text.trim().startsWith("Jane Doe")).toBe(true);
    expect(text.trim().endsWith("ExpressJS")).toBe(true);
  });
});

describe("page count", () => {
  afterAll(closePdfRenderer);

  it("reports more than one page when the CV overflows", async () => {
    const longCv: Cv = {
      header: { name: "Long Person", title: "Engineer", email: "long@example.com" },
      sections: [
        {
          kind: "experience",
          heading: "Experience",
          entries: Array.from({ length: 30 }, (_, i) => ({
            organisation: `Company ${i}`,
            title: "Engineer",
            start: { year: 2020, month: 1 },
            end: "present" as const,
            bullets: ["Did a thing", "Did another thing", "And one more"],
          })),
        },
      ],
    };
    const { pageCount } = await renderPdf(renderCvHtml(longCv));
    expect(pageCount).toBeGreaterThan(1);
  });
});

describe("renderCvHtml", () => {
  it("escapes CV text so it cannot inject markup", () => {
    const html = renderCvHtml({
      header: { name: "<script>alert(1)</script>", title: "R&D \"Lead\"", email: "x@example.com" },
      sections: [{ kind: "summary", heading: "Summary", text: "<b>bold</b>" }],
    });
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>bold</b>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("R&amp;D &quot;Lead&quot;");
  });
});

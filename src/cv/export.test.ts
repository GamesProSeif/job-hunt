import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSampleCvVersion, twoPageCv } from "@/cv/test-fixtures";
import { extractText, getDocumentProxy } from "unpdf";
import { openDb } from "@/db/client";
import { renderCvHtml } from "./render-html";
import { closePdfRenderer, renderPdf } from "./render-pdf";
import { cvSchema, type Cv } from "./schema";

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

/** Each page's lines of text, as an ATS reads them from the PDF. */
async function pageLines(pdf: Uint8Array): Promise<string[][]> {
  const doc = await getDocumentProxy(new Uint8Array(pdf));
  const { text } = await extractText(doc, { mergePages: false });
  return text.map((page) => page.split("\n").map((line) => line.trim()).filter(Boolean));
}

/** The first line each entry of `cv` renders to starts with this: the organisation, project name or list title. */
function entryOpenings(cv: Cv): string[] {
  return cv.sections.flatMap((section) => {
    switch (section.kind) {
      case "experience":
      case "education":
        return section.entries.map((e) => e.organisation);
      case "projects":
        return section.entries.map((e) => e.name);
      case "list":
        return section.entries.map((e) => e.title);
      default:
        return [];
    }
  });
}

/** Where a page break leaves a section heading alone at the bottom of a page, or splits an entry across two pages. */
function pageBreakFaults(cv: Cv, pages: string[][]): string[] {
  const headings = new Set(cv.sections.map((s) => s.heading));
  const openings = entryOpenings(cv);
  const faults: string[] = [];
  for (let i = 0; i + 1 < pages.length; i++) {
    const last = pages[i].at(-1)!;
    const first = pages[i + 1][0];
    if (headings.has(last)) faults.push(`"${last}" is the last line of page ${i + 1}`);
    if (!headings.has(first) && !openings.some((opening) => first.startsWith(opening))) {
      faults.push(`page ${i + 2} starts mid-entry: "${first}"`);
    }
  }
  return faults;
}

describe("a two-page CV", () => {
  afterAll(closePdfRenderer);
  const cv = cvSchema.parse(twoPageCv);

  it("keeps each section heading with its content and each entry on one page", async () => {
    const { pdf, pageCount } = await renderPdf(renderCvHtml(cv));
    expect(pageCount).toBe(2);
    expect(pageBreakFaults(cv, await pageLines(pdf))).toEqual([]);
  });

  // These guard the fixture: if its page break drifted somewhere harmless, the test above would pass vacuously.
  it.each([
    ["break-after: avoid", '"Projects" is the last line of page 1'],
    ["break-inside: avoid", 'page 2 starts mid-entry: "• A meal planning web app with shopping lists, built with Next.js and SQLite"'],
  ])("would break badly without the Harvard style's %s", async (rule, fault) => {
    const { pdf } = await renderPdf(renderCvHtml(cv).replaceAll(rule, ""));
    expect(pageBreakFaults(cv, await pageLines(pdf))).toEqual([fault]);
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

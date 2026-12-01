import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { extractText, getDocumentProxy } from "unpdf";
import { closePdfRenderer, renderPdf } from "@/cv/render-pdf";
import { coverLetterPdfFileName, type PrintableCoverLetter } from "./markup";
import { renderCoverLetterHtml } from "./render";

const printable: PrintableCoverLetter = {
  sender: {
    name: "Alex Morgan",
    title: "Full-Stack Engineer (AI / LLM Applications)",
    email: "me@example.com",
    phone: "+1 555 010 0199",
    location: "Springfield, USA",
    linkedin: "linkedin.com/in/me",
  },
  date: "2026-11-30",
  letter: {
    recipient: { name: "Jane Doe", company: "Acme & Co" },
    greeting: "Dear Jane,",
    paragraphs: ["I build LLM applications <fast>.", "I would like to build them at Acme."],
    signOff: "Kind regards,",
  },
};

describe("rendering a cover letter", () => {
  let html: string;
  let pageCount: number;
  let text: string;

  beforeAll(async () => {
    html = renderCoverLetterHtml(printable);
    const rendered = await renderPdf(html);
    pageCount = rendered.pageCount;
    const doc = await getDocumentProxy(new Uint8Array(rendered.pdf));
    ({ text } = await extractText(doc, { mergePages: true }));
  });

  afterAll(closePdfRenderer);

  it("uses the CV's header and typography", () => {
    expect(html).toContain("<h1>Alex Morgan</h1>");
    expect(html).toContain('href="mailto:me@example.com"');
    expect(html).toContain("font-family: Carlito");
    expect(html).toContain("@font-face{font-family:Carlito");
  });

  it("escapes the letter's text", () => {
    expect(html).toContain("Acme &amp; Co");
    expect(html).toContain("applications &lt;fast&gt;.");
  });

  it("prints a one-page PDF with the letter's parts in order and the sender's name under the sign-off", () => {
    expect(pageCount).toBe(1);
    const order = [
      "Alex Morgan",
      "me@example.com",
      "30 November 2026",
      "Jane Doe",
      "Acme & Co",
      "Dear Jane,",
      "I build LLM applications <fast>.",
      "I would like to build them at Acme.",
      "Kind regards,",
    ];
    const positions = order.map((part) => text.indexOf(part));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(text.lastIndexOf("Alex Morgan")).toBeGreaterThan(text.indexOf("Kind regards,"));
  });

  it("leaves out the recipient's name when there is none", () => {
    const noName = renderCoverLetterHtml({ ...printable, letter: { ...printable.letter, recipient: { company: "Acme" } } });
    expect(noName).not.toContain("Jane Doe");
    expect(noName).toContain("Acme");
  });
});

describe("the cover letter's PDF file name", () => {
  it("names the sender and the company", () => {
    expect(coverLetterPdfFileName(printable.sender, "Acme")).toBe("Alex Morgan - Cover Letter - Acme.pdf");
  });

  it("drops characters that cannot go in a file name", () => {
    expect(coverLetterPdfFileName(printable.sender, "Acme/Beta: Labs")).toBe("Alex Morgan - Cover Letter - Acme Beta Labs.pdf");
  });
});

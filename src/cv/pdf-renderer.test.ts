import { describe, expect, it } from "vitest";
import { createPdfRenderer } from "./pdf-renderer";

/** A minimal PDF with `pages` blank pages, as a printer would return it. */
function blankPdf(pages: number): Uint8Array {
  const kids = Array.from({ length: pages }, (_, i) => `${i + 3} 0 R`).join(" ");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`,
    ...Array.from({ length: pages }, () => "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>"),
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, i) => {
    offsets.push(body.length);
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(body);
}

describe("a PDF renderer over a printer", () => {
  it("returns the printed PDF with its page count", async () => {
    const printed = blankPdf(2);
    const seen: string[] = [];
    const renderer = createPdfRenderer(async (html) => {
      seen.push(html);
      return printed;
    });

    const { pdf, pageCount } = await renderer.render("<html>cv</html>");

    expect(seen).toEqual(["<html>cv</html>"]);
    expect(pdf).toEqual(printed);
    expect(pageCount).toBe(2);
  });

  it("counts a one-page PDF as one page", async () => {
    expect((await createPdfRenderer(async () => blankPdf(1)).render("x")).pageCount).toBe(1);
  });
});

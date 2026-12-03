import { getDocumentProxy } from "unpdf";
import type { PdfPrinter } from "@/platform/services";

/** A rendered PDF and how many pages it has. */
export type RenderedPdf = { pdf: Uint8Array; pageCount: number };

/** Renders standalone HTML documents (a CV, a cover letter) to PDF, with the page count. */
export type PdfRenderer = { render(html: string): Promise<RenderedPdf> };

/** A renderer printing with `print` (Playwright or Electron) and counting the pages of what it prints. */
export function createPdfRenderer(print: PdfPrinter): PdfRenderer {
  return {
    async render(html) {
      const pdf = await print(html);
      const doc = await getDocumentProxy(pdf.slice());
      return { pdf, pageCount: doc.numPages };
    },
  };
}

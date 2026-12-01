import { chromium, type Browser } from "playwright";
import { getDocumentProxy } from "unpdf";

export type RenderedPdf = { pdf: Uint8Array; pageCount: number };

const globalForBrowser = globalThis as unknown as { pdfBrowser?: Promise<Browser> };

/** The headless Chromium shared by the app's PDF rendering and page reading; started on first use. */
export function sharedBrowser(): Promise<Browser> {
  globalForBrowser.pdfBrowser ??= chromium.launch().catch((error) => {
    globalForBrowser.pdfBrowser = undefined;
    throw error;
  });
  return globalForBrowser.pdfBrowser;
}

/**
 * Print a standalone HTML document (a CV, a cover letter) to PDF with headless Chromium.
 * Page size and margins come from the document's CSS `@page` rule; no header or footer is added.
 */
export async function renderPdf(html: string): Promise<RenderedPdf> {
  const context = await (await sharedBrowser()).newContext();
  try {
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    const buffer = await page.pdf({ preferCSSPageSize: true, printBackground: true, displayHeaderFooter: false });
    const pdf = new Uint8Array(buffer);
    const doc = await getDocumentProxy(pdf.slice());
    return { pdf, pageCount: doc.numPages };
  } finally {
    await context.close();
  }
}

/** Shut down the shared browser (tests and scripts call this before exiting). */
export async function closePdfRenderer(): Promise<void> {
  const pending = globalForBrowser.pdfBrowser;
  globalForBrowser.pdfBrowser = undefined;
  if (pending) await (await pending).close();
}

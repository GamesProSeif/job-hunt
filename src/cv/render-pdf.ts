import { closePlaywright, playwrightPrintPdf } from "@/platform/playwright";
import { platformServices } from "@/platform/services";
import { createPdfRenderer, type RenderedPdf } from "./pdf-renderer";

export type { RenderedPdf } from "./pdf-renderer";

/**
 * Print a standalone HTML document (a CV, a cover letter) to PDF, with its page count: with Electron's Chromium in
 * the app, Playwright's in development. Page size and margins come from the document's CSS `@page` rule.
 */
export function renderPdf(html: string): Promise<RenderedPdf> {
  return createPdfRenderer(platformServices().printPdf ?? playwrightPrintPdf).render(html);
}

/** Shut down the development browser (tests and scripts call this before exiting). */
export const closePdfRenderer = closePlaywright;

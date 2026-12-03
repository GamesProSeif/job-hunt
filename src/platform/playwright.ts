import type { Browser, BrowserContext } from "playwright";
import { PAGE_TIMEOUT_MS, SETTLE_MS, type PageReader, type PdfPrinter } from "./services";

/**
 * The development implementations of the platform services, on Playwright's headless Chromium. Playwright is a dev
 * dependency, loaded only when one of these is first used, and left out of the packaged app.
 */

const globalForBrowser = globalThis as unknown as { pdfBrowser?: Promise<Browser> };

/** The headless Chromium shared by PDF printing and page reading; started on first use. */
function sharedBrowser(): Promise<Browser> {
  globalForBrowser.pdfBrowser ??= import("playwright")
    .then(({ chromium }) => chromium.launch())
    .catch((error) => {
      globalForBrowser.pdfBrowser = undefined;
      throw error;
    });
  return globalForBrowser.pdfBrowser;
}

async function withContext<T>(read: (context: BrowserContext) => Promise<T>): Promise<T> {
  const context = await (await sharedBrowser()).newContext({ javaScriptEnabled: true });
  try {
    return await read(context);
  } finally {
    await context.close();
  }
}

/** Prints with Playwright's page.pdf: the CSS page size, no margins of its own, backgrounds, no header or footer. */
export const playwrightPrintPdf: PdfPrinter = (html) =>
  withContext(async (context) => {
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    const buffer = await page.pdf({ preferCSSPageSize: true, printBackground: true, displayHeaderFooter: false });
    return new Uint8Array(buffer);
  });

/** Reads pages in a fresh browser context each time; HTML in hand is loaded with every request aborted. */
export const playwrightPageReader: PageReader = {
  readPage: (source, script) =>
    withContext(async (context) => {
      const page = await context.newPage();
      page.setDefaultTimeout(PAGE_TIMEOUT_MS);
      if ("html" in source) {
        await page.route("**/*", (route) => route.abort());
        await page.setContent(source.html, { waitUntil: "domcontentloaded" });
      } else {
        const response = await page.goto(source.url, { waitUntil: "domcontentloaded" });
        if (response && !response.ok()) throw new Error(`The posting answered ${response.status()} ${response.statusText()}`.trim());
        await page.waitForLoadState("networkidle", { timeout: SETTLE_MS }).catch(() => {
          // Still busy (analytics, chat widgets): read what has rendered.
        });
      }
      return String(await page.evaluate<unknown>(script));
    }),
};

/** Shut down the shared browser (tests and scripts call this before exiting). */
export async function closePlaywright(): Promise<void> {
  const pending = globalForBrowser.pdfBrowser;
  globalForBrowser.pdfBrowser = undefined;
  if (pending) await (await pending).close();
}

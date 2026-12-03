/**
 * What the app needs a browser (or the desktop) for, behind interfaces with two implementations: Playwright's headless Chromium in
 * development (`src/platform/playwright.ts`, the default) and Electron's own Chromium in the packaged app
 * (`electron/browser-services.ts`). The Electron shell installs its implementations with `setPlatformServices` before
 * the server takes requests. They live on `globalThis` because the shell and the Next server are bundled separately
 * but run in one process.
 */

/** How long loading a page, or evaluating a script in it, may take. Both implementations use these. */
export const PAGE_TIMEOUT_MS = 20_000;
/** How long to let a script-rendered page settle after it loads (until the network is idle, at most this long). */
export const SETTLE_MS = 5_000;

/** Prints a standalone HTML document to PDF; page size and margins come from its CSS `@page` rule, with no header or footer. */
export type PdfPrinter = (html: string) => Promise<Uint8Array>;

/** A page to read: one on the web, or HTML already in hand (loaded with every network request blocked). */
export type PageSource = { url: string } | { html: string };

/** Opens pages in a real browser, so script-rendered ones work. */
export type PageReader = {
  /**
   * Load `source`, let it settle, and return the string the JavaScript expression `script` evaluates to in it.
   * Throws when a web page cannot be loaded or answers with an HTTP error.
   */
  readPage(source: PageSource, script: string): Promise<string>;
};

/** Opens a folder in the system's file manager (Settings' Open logs folder). */
export type FolderOpener = (dir: string) => Promise<void>;

/**
 * The Electron implementations, when the shell has installed them; a missing printer or reader falls back to
 * Playwright, and with no folder opener (in the browser, in development) the folder's path is shown instead.
 */
export type PlatformServices = { printPdf?: PdfPrinter; pageReader?: PageReader; openFolder?: FolderOpener };

const globalForServices = globalThis as unknown as { jobHuntPlatformServices?: PlatformServices };

/** The implementations the Electron shell installed; empty in development. */
export function platformServices(): PlatformServices {
  return globalForServices.jobHuntPlatformServices ?? {};
}

/** Install the Electron implementations (the shell calls this at start). */
export function setPlatformServices(services: PlatformServices): void {
  globalForServices.jobHuntPlatformServices = services;
}

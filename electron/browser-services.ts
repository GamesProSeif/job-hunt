import { BrowserWindow, session, type Session, type WebContents } from "electron";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { PAGE_TIMEOUT_MS as TIMEOUT_MS, SETTLE_MS, type PageReader, type PageSource, type PdfPrinter } from "../src/platform/services";

/**
 * The packaged app's platform services on Electron's own Chromium, in hidden windows: printing with
 * `webContents.printToPDF`, reading pages by evaluating a script in them. Their Playwright twins are in
 * `src/platform/playwright.ts`, and must behave the same.
 */

/** As Playwright's "networkidle": settled once no request has been in flight for this long. */
const IDLE_MS = 500;

function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${what} timed out after ${ms / 1000} s`)), ms);
    promise.then(
      (value) => (clearTimeout(timer), resolve(value)),
      (error: unknown) => (clearTimeout(timer), reject(error)),
    );
  });
}

/** A hidden, sandboxed window that opens nothing else. */
function hiddenWindow(partition: Session): BrowserWindow {
  const window = new BrowserWindow({
    show: false,
    webPreferences: { session: partition, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
  });
  window.webContents.setAudioMuted(true);
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  return window;
}

/** Write `html` to a throwaway file in `tmpDir`, since data URLs are capped in length; removed after `read`. */
async function withHtmlFile<T>(tmpDir: string, html: string, read: (file: string) => Promise<T>): Promise<T> {
  await fs.mkdir(tmpDir, { recursive: true });
  const file = path.join(tmpDir, `page-${randomUUID()}.html`);
  await fs.writeFile(file, html, "utf8");
  try {
    return await read(file);
  } finally {
    await fs.rm(file, { force: true });
  }
}

/** Requests in flight per window, so a read can wait for the network to go quiet; and which windows are offline. */
type Tracker = { pending: Set<number>; lastActivity: number; offline: boolean };
const trackers = new Map<number, Tracker>();

function isAllowedOffline(details: Electron.OnBeforeRequestListenerDetails): boolean {
  // Only the page's own file: every other request (scripts, images, fonts, fetches) is blocked.
  return details.resourceType === "mainFrame" && details.url.startsWith("file:");
}

let printSession: Session | undefined;
/** In memory, offline: CVs and letters carry their fonts inline and need nothing else. */
function getPrintSession(): Session {
  if (!printSession) {
    printSession = session.fromPartition("job-hunt-print");
    printSession.on("will-download", (event) => event.preventDefault());
    printSession.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !details.url.startsWith("file:") && !details.url.startsWith("data:") }));
  }
  return printSession;
}

let readerSession: Session | undefined;
/** In memory, and apart from the app's own session, so job sites never see the launch cookie. */
function getReaderSession(): Session {
  if (readerSession) return readerSession;
  const ses = session.fromPartition("job-hunt-reader");
  // A posting link that turns out to be a file is not read.
  ses.on("will-download", (event) => event.preventDefault());
  // Some job sites turn away browsers that name themselves Electron.
  ses.setUserAgent(ses.getUserAgent().replace(/\s(job-hunt|Job Hunt)\/\S+/gi, "").replace(/\sElectron\/\S+/, ""));
  const tracker = (webContentsId: number | undefined) => (webContentsId === undefined ? undefined : trackers.get(webContentsId));
  ses.webRequest.onBeforeRequest((details, callback) => {
    const t = tracker(details.webContentsId);
    if (t?.offline && !isAllowedOffline(details)) return callback({ cancel: true });
    if (t) {
      t.pending.add(details.id);
      t.lastActivity = Date.now();
    }
    callback({});
  });
  const done = (details: { id: number; webContentsId?: number }) => {
    const t = tracker(details.webContentsId);
    if (t?.pending.delete(details.id)) t.lastActivity = Date.now();
  };
  ses.webRequest.onCompleted(done);
  ses.webRequest.onErrorOccurred(done);
  readerSession = ses;
  return ses;
}

/** Resolves once no request has been in flight for IDLE_MS, or after SETTLE_MS whatever happens. */
async function settle(t: Tracker): Promise<void> {
  const until = Date.now() + SETTLE_MS;
  while (Date.now() < until) {
    if (t.pending.size === 0 && Date.now() - t.lastActivity >= IDLE_MS) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

/** Load `url` in `contents`, resolving at DOMContentLoaded; throws when it cannot be loaded or answers an HTTP error. */
function load(contents: WebContents, url: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let status: { code: number; text: string } | undefined;
    contents.on("did-navigate", (_event, _url, code, text) => void (status = { code, text }));
    contents.on("did-fail-load", (_event, code, description, _url, isMainFrame) => {
      // -3 is ERR_ABORTED: a navigation replaced by another (a redirect done in script), not a failure.
      if (isMainFrame && code !== -3) reject(new Error(`The posting could not be loaded: ${description} (${code})`));
    });
    contents.once("dom-ready", () => {
      if (status && status.code !== 0 && (status.code < 200 || status.code > 299)) reject(new Error(`The posting answered ${status.code} ${status.text}`.trim()));
      else resolve();
    });
    contents.loadURL(url).catch(() => {
      // Failures are reported through did-fail-load above.
    });
  });
}

/** The printer and page reader the shell installs with `setPlatformServices`; throwaway files go in `tmpDir`. */
export function createElectronServices({ tmpDir }: { tmpDir: string }): { printPdf: PdfPrinter; pageReader: PageReader } {
  const printPdf: PdfPrinter = (html) =>
    withHtmlFile(tmpDir, html, async (file) => {
      const window = hiddenWindow(getPrintSession());
      try {
        await withTimeout(window.loadFile(file), TIMEOUT_MS, "Loading the document");
        await withTimeout(window.webContents.executeJavaScript("document.fonts.ready.then(() => true)") as Promise<unknown>, TIMEOUT_MS, "Loading the fonts");
        // As Playwright's page.pdf: the CSS page size, no margins of its own, backgrounds, no header or footer.
        const pdf = await window.webContents.printToPDF({
          preferCSSPageSize: true,
          printBackground: true,
          displayHeaderFooter: false,
          margins: { top: 0, bottom: 0, left: 0, right: 0 },
        });
        return new Uint8Array(pdf);
      } finally {
        window.destroy();
      }
    });

  async function readIn(source: PageSource, script: string, offline: boolean): Promise<string> {
    const window = hiddenWindow(getReaderSession());
    const contents = window.webContents;
    const t: Tracker = { pending: new Set(), lastActivity: Date.now(), offline };
    trackers.set(contents.id, t);
    try {
      if ("html" in source) {
        await withHtmlFile(tmpDir, source.html, async (file) => {
          await withTimeout(load(contents, pathToFileURL(file).href), TIMEOUT_MS, "Loading the page");
        });
      } else {
        await withTimeout(load(contents, source.url), TIMEOUT_MS, "Loading the posting");
        await settle(t);
      }
      return String(await withTimeout(contents.executeJavaScript(script) as Promise<unknown>, TIMEOUT_MS, "Reading the page"));
    } finally {
      trackers.delete(contents.id);
      window.destroy();
    }
  }

  const pageReader: PageReader = {
    readPage: (source, script) => readIn(source, script, "html" in source),
  };

  return { printPdf, pageReader };
}

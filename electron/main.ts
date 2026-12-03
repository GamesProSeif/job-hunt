import { app, BrowserWindow, dialog, safeStorage, session, shell } from "electron";
import { autoUpdater } from "electron-updater";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createEncryptedFileTokenStore, setTokenStore } from "../src/agent/token-store";
import { LAUNCH_COOKIE } from "../src/platform/launch-gate";
import { logInfo, startLogging } from "../src/platform/log";
import { appPaths } from "../src/platform/paths";
import { setPlatformServices } from "../src/platform/services";
import { createElectronServices } from "./browser-services";
import { startNextServer, type RunningServer } from "./next-server";
import { startAutoUpdate } from "./updater";

/**
 * The Windows app (ADR-0001): the Next.js standalone server runs here in the main process, on 127.0.0.1 and a random
 * port, and answers only requests carrying a secret generated at this launch, which only this app's window is given.
 * Data lives in the per-user app-data folder; PDFs and postings use Electron's own Chromium.
 */

(process.env as Record<string, string>).NODE_ENV = "production";

/** The staged standalone server, beside the app: `resources/server` when installed, `dist/stage/server` when run from the repo. */
const serverDir = path.join(path.dirname(app.getAppPath()), "server");
process.env.JOB_HUNT_APP_DIR = serverDir;
process.env.JOB_HUNT_DATA_DIR = path.join(app.getPath("userData"), "data");
process.env.JOB_HUNT_APP_VERSION = app.getVersion();
// A development override left in the user's environment must not move the app's database out of app-data.
delete process.env.DATABASE_PATH;
const paths = appPaths();

/** The log file (src/platform/log.ts), capped in size and shared with the server, which runs in this process: errors,
 * warnings, start-up and agent runs. */
function startAppLogging(): void {
  startLogging(paths.logsDir);
  process.on("uncaughtException", (error) => console.error("Uncaught exception", error));
  process.on("unhandledRejection", (reason) => console.error("Unhandled rejection", reason));
}

async function installServices(): Promise<void> {
  if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new Error("Windows cannot encrypt the Claude token for this user (safeStorage is unavailable).");
  const tokenStore = createEncryptedFileTokenStore({
    file: path.join(paths.dataDir, "claude-token.bin"),
    cipher: {
      encrypt: (text) => safeStorage.encryptStringAsync(text),
      decrypt: async (data) => (await safeStorage.decryptStringAsync(data)).result,
    },
  });
  await tokenStore.load();
  setTokenStore(tokenStore);
  setPlatformServices({
    ...createElectronServices({ tmpDir: paths.tmpDir }),
    openFolder: async (dir) => {
      fs.mkdirSync(dir, { recursive: true });
      const error = await shell.openPath(dir);
      if (error) throw new Error(error);
    },
  });
}

function isAppUrl(url: string, origin: string): boolean {
  try {
    return new URL(url).origin === origin;
  } catch {
    return false;
  }
}

function openOutside(url: string): void {
  if (/^https?:\/\//i.test(url) || /^mailto:/i.test(url)) void shell.openExternal(url);
}

/**
 * Pages of the app open in `window`; links elsewhere (postings, docs) open in the user's browser. App pages opened as
 * new windows (the PDF links) get a window of their own, which shares the session, and so the launch cookie, and is
 * locked the same way. Only the app's own windows are locked: the hidden print and reader windows follow redirects.
 */
function lockNavigation(window: BrowserWindow, origin: string): void {
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isAppUrl(url, origin)) {
      return { action: "allow", overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } } };
    }
    openOutside(url);
    return { action: "deny" };
  });
  window.webContents.on("did-create-window", (child) => lockNavigation(child, origin));
  window.webContents.on("will-navigate", (event, url) => {
    if (isAppUrl(url, origin)) return;
    event.preventDefault();
    openOutside(url);
  });
}

async function openWindow(server: RunningServer, secret: string): Promise<BrowserWindow> {
  await session.defaultSession.cookies.set({ url: server.origin, name: LAUNCH_COOKIE, value: secret, httpOnly: true, sameSite: "strict" });
  const window = new BrowserWindow({
    width: 1360,
    height: 900,
    title: "Job Hunt",
    autoHideMenuBar: true,
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  lockNavigation(window, server.origin);
  window.once("ready-to-show", () => window.show());
  // Not awaited as part of start-up: a first load cut short (a redirect, a click before it finished) rejects with
  // ERR_ABORTED, which is no reason to quit.
  window.loadURL(server.origin).catch((error: unknown) => console.warn("The first page load did not finish", error));
  return window;
}

/** Updates come from GitHub Releases (electron-updater, configured by electron-builder.yml's publish); only the
 * installed app updates, not `yarn electron` on a staged folder. */
function keepUpdated(window: BrowserWindow): void {
  if (!app.isPackaged) return;
  // Its errors also come as "error" events, which startAutoUpdate logs: logging them here too would double them.
  autoUpdater.logger = { info: (message) => logInfo(String(message)), warn: (message) => console.warn(message), error: () => {}, debug: () => {} };
  void startAutoUpdate({
    updater: autoUpdater,
    log: { info: (message) => logInfo(message), warn: (message, error) => console.warn(message, error) },
    askToRestart: async (version) => {
      const options = {
        type: "info" as const,
        title: "Update ready",
        message: `Job Hunt ${version} is ready to install.`,
        detail: "Restart now to install it, or it installs the next time you quit.",
        buttons: ["Restart now", "Later"],
        defaultId: 0,
        cancelId: 1,
      };
      const { response } = window.isDestroyed() ? await dialog.showMessageBox(options) : await dialog.showMessageBox(window, options);
      return response === 0;
    },
  });
}

async function start(): Promise<void> {
  startAppLogging();
  logInfo(`Job Hunt ${app.getVersion()} starting; data in ${paths.dataDir}`);
  await app.whenReady();
  await installServices();
  const secret = randomBytes(32).toString("hex");
  const server = await startNextServer({ dir: serverDir, secret });
  logInfo(`Server listening on ${server.origin}`);
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", () => void server.close());
  keepUpdated(await openWindow(server, secret));
}

if (!app.requestSingleInstanceLock()) {
  // One app per user: two servers on one database would step on each other.
  app.quit();
} else {
  app.on("second-instance", () => {
    const [window] = BrowserWindow.getAllWindows();
    if (window) {
      if (window.isMinimized()) window.restore();
      window.focus();
    }
  });
  start().catch((error: unknown) => {
    console.error("Start-up failed", error);
    dialog.showErrorBox("Job Hunt could not start", `${error instanceof Error ? error.message : String(error)}\n\nThe log is in ${paths.logsDir}.`);
    app.exit(1);
  });
}

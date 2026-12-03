/** What the app uses of electron-updater's `autoUpdater`. */
export type Updater = {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  on(event: "update-downloaded", listener: (info: { version: string }) => void): unknown;
  on(event: "error", listener: (error: Error) => void): unknown;
  checkForUpdates(): Promise<unknown>;
  quitAndInstall(): void;
};

export type UpdateLog = { info(message: string): void; warn(message: string, error?: unknown): void };

/**
 * Keep the installed app up to date from this repo's GitHub Releases (the publish config in electron-builder.yml):
 * check once at start and download any newer version in the background. Once it is downloaded, the user is asked to
 * restart into it; if they put it off, it installs when they next quit. Failures (offline, no release yet, a bad
 * download) are logged and never stop the app.
 */
export async function startAutoUpdate({
  updater,
  askToRestart,
  log,
}: {
  updater: Updater;
  /** Whether to restart now into `version`; false leaves it for the next quit. */
  askToRestart: (version: string) => Promise<boolean>;
  log: UpdateLog;
}): Promise<void> {
  // A failed check is both emitted as "error" and thrown, as the same error: log it once.
  const logged = new WeakSet<object>();
  const warn = (error: unknown) => {
    if (typeof error === "object" && error !== null) {
      if (logged.has(error)) return;
      logged.add(error);
    }
    log.warn("The update check or download failed", error);
  };

  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.on("error", warn);
  updater.on("update-downloaded", ({ version }) => {
    log.info(`Update ${version} downloaded`);
    askToRestart(version).then(
      (restart) => {
        if (restart) updater.quitAndInstall();
      },
      (error: unknown) => log.warn("Could not ask to restart into the update", error),
    );
  });
  try {
    await updater.checkForUpdates();
  } catch (error) {
    warn(error);
  }
}

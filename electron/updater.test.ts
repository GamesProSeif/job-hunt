import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { startAutoUpdate } from "./updater";

/** Stands in for electron-updater's autoUpdater: an event emitter with its settings and two actions. */
function fakeUpdater(check: () => Promise<unknown> = async () => null) {
  return Object.assign(new EventEmitter(), {
    autoDownload: false,
    autoInstallOnAppQuit: false,
    checkForUpdates: vi.fn(check),
    quitAndInstall: vi.fn(),
  });
}

const quietLog = () => ({ info: vi.fn(), warn: vi.fn() });

describe("updating the installed app", () => {
  it("checks for an update at start, downloading it and installing it on quit", async () => {
    const updater = fakeUpdater();
    await startAutoUpdate({ updater, askToRestart: async () => false, log: quietLog() });
    expect(updater.checkForUpdates).toHaveBeenCalledOnce();
    expect(updater.autoDownload).toBe(true);
    expect(updater.autoInstallOnAppQuit).toBe(true);
  });

  it("offers to restart once the update is downloaded, and installs it when the user agrees", async () => {
    const updater = fakeUpdater();
    const askToRestart = vi.fn(async () => true);
    await startAutoUpdate({ updater, askToRestart, log: quietLog() });
    updater.emit("update-downloaded", { version: "1.2.0" });
    await vi.waitFor(() => expect(updater.quitAndInstall).toHaveBeenCalledOnce());
    expect(askToRestart).toHaveBeenCalledWith("1.2.0");
  });

  it("leaves the update for the next quit when the user says later", async () => {
    const updater = fakeUpdater();
    const askToRestart = vi.fn(async () => false);
    await startAutoUpdate({ updater, askToRestart, log: quietLog() });
    updater.emit("update-downloaded", { version: "1.2.0" });
    await vi.waitFor(() => expect(askToRestart).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
  });

  it("logs a failed check (offline, or no release yet) instead of failing start-up", async () => {
    const updater = fakeUpdater(async () => {
      throw new Error("net::ERR_INTERNET_DISCONNECTED");
    });
    const log = quietLog();
    await expect(startAutoUpdate({ updater, askToRestart: async () => false, log })).resolves.toBeUndefined();
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("update"), expect.objectContaining({ message: "net::ERR_INTERNET_DISCONNECTED" }));
  });

  it("logs a failed download, which the updater reports as an error event", async () => {
    const updater = fakeUpdater();
    const log = quietLog();
    await startAutoUpdate({ updater, askToRestart: async () => false, log });
    updater.emit("error", new Error("sha512 checksum mismatch"));
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("update"), expect.objectContaining({ message: "sha512 checksum mismatch" }));
  });
});

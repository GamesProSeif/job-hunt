/** Runs once when the server starts: starts the log file, and interrupts the agent runs the last process left active. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startLogging } = await import("./platform/log");
  const { appPaths } = await import("./platform/paths");
  // In the Electron app the shell already started it, in this same process.
  startLogging(appPaths().logsDir);
  const { getScheduler } = await import("./runs/runner");
  getScheduler();
}

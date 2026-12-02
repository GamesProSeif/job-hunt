/** Runs once when the server starts: interrupts the agent runs the last process left active. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { getScheduler } = await import("./runs/runner");
  getScheduler();
}

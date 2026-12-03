import { timingSafeEqual } from "node:crypto";

/**
 * The cookie the Electron window is given at start-up. It holds this launch's secret, generated afresh at every
 * launch; the local server refuses every request without it, so other local processes and browsers cannot use the app.
 */
export const LAUNCH_COOKIE = "job_hunt_launch";

/** Whether a request's `Cookie` header carries `secret` as the launch cookie. Never true for an empty secret. */
export function hasLaunchSecret(cookieHeader: string | undefined, secret: string): boolean {
  if (!secret || !cookieHeader) return false;
  const expected = Buffer.from(secret);
  for (const pair of cookieHeader.split(";")) {
    const at = pair.indexOf("=");
    if (at === -1 || pair.slice(0, at).trim() !== LAUNCH_COOKIE) continue;
    const given = Buffer.from(pair.slice(at + 1).trim());
    if (given.length === expected.length && timingSafeEqual(given, expected)) return true;
  }
  return false;
}

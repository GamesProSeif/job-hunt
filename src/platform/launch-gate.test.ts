import { describe, expect, it } from "vitest";
import { LAUNCH_COOKIE, hasLaunchSecret } from "./launch-gate";

const SECRET = "3f9c0a7d2b6e4c1f8a5d0e9b7c3a1f6e";

describe("the launch gate", () => {
  it("lets in a request that carries this launch's secret", () => {
    expect(hasLaunchSecret(`${LAUNCH_COOKIE}=${SECRET}`, SECRET)).toBe(true);
    expect(hasLaunchSecret(`theme=dark; ${LAUNCH_COOKIE}=${SECRET}; other=1`, SECRET)).toBe(true);
  });

  it("refuses a request with no cookie, another cookie, or a wrong secret", () => {
    expect(hasLaunchSecret(undefined, SECRET)).toBe(false);
    expect(hasLaunchSecret("", SECRET)).toBe(false);
    expect(hasLaunchSecret("theme=dark", SECRET)).toBe(false);
    expect(hasLaunchSecret(`${LAUNCH_COOKIE}=wrong`, SECRET)).toBe(false);
    expect(hasLaunchSecret(`${LAUNCH_COOKIE}=${SECRET}x`, SECRET)).toBe(false);
    expect(hasLaunchSecret(`x${LAUNCH_COOKIE}=${SECRET}`, SECRET)).toBe(false);
  });

  it("refuses a secret from an earlier launch", () => {
    expect(hasLaunchSecret(`${LAUNCH_COOKIE}=0123456789abcdef0123456789abcdef`, SECRET)).toBe(false);
  });

  it("never lets anything in when there is no secret to check against", () => {
    expect(hasLaunchSecret(`${LAUNCH_COOKIE}=`, "")).toBe(false);
  });
});

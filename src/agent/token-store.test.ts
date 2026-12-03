import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createEnvFileTokenStore, createMemoryTokenStore, displayToken } from "./token-store";

let dir: string;
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
const tempFile = () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "job-hunt-token-"));
  return path.join(dir, ".env.local");
};

describe("the dev token store", () => {
  it("reads the token the app started with", () => {
    const store = createEnvFileTokenStore({ file: tempFile(), env: { CLAUDE_CODE_OAUTH_TOKEN: " tok-1\n" } });

    expect(store.get()).toBe("tok-1");
  });

  it("has no token when none is set or it is blank", () => {
    expect(createEnvFileTokenStore({ file: tempFile(), env: {} }).get()).toBeUndefined();
    expect(createEnvFileTokenStore({ file: tempFile(), env: { CLAUDE_CODE_OAUTH_TOKEN: "  " } }).get()).toBeUndefined();
  });

  it("set updates the value at once, without a restart, and writes it to .env.local", () => {
    const file = tempFile();
    const env: Record<string, string | undefined> = {};
    const store = createEnvFileTokenStore({ file, env });

    store.set("  tok-2 ");

    expect(store.get()).toBe("tok-2");
    expect(env.CLAUDE_CODE_OAUTH_TOKEN).toBe("tok-2");
    expect(fs.readFileSync(file, "utf8")).toBe("CLAUDE_CODE_OAUTH_TOKEN=tok-2\n");
  });

  it("set replaces the line and keeps the other variables of .env.local", () => {
    const file = tempFile();
    fs.writeFileSync(file, "FOO=1\nCLAUDE_CODE_OAUTH_TOKEN=old\nBAR=2\n");
    const store = createEnvFileTokenStore({ file, env: {} });

    store.set("new");

    expect(fs.readFileSync(file, "utf8")).toBe("FOO=1\nCLAUDE_CODE_OAUTH_TOKEN=new\nBAR=2\n");
  });

  it("set appends to a file that does not end with a newline", () => {
    const file = tempFile();
    fs.writeFileSync(file, "FOO=1");

    createEnvFileTokenStore({ file, env: {} }).set("tok");

    expect(fs.readFileSync(file, "utf8")).toBe("FOO=1\nCLAUDE_CODE_OAUTH_TOKEN=tok\n");
  });

  it("clear forgets the token and removes only its line", () => {
    const file = tempFile();
    fs.writeFileSync(file, "FOO=1\nCLAUDE_CODE_OAUTH_TOKEN=old\n");
    const env: Record<string, string | undefined> = { CLAUDE_CODE_OAUTH_TOKEN: "old" };
    const store = createEnvFileTokenStore({ file, env });

    store.clear();

    expect(store.get()).toBeUndefined();
    expect(fs.readFileSync(file, "utf8")).toBe("FOO=1\n");
  });

  it("clear works when there is no file", () => {
    const store = createEnvFileTokenStore({ file: tempFile(), env: { CLAUDE_CODE_OAUTH_TOKEN: "x" } });

    store.clear();

    expect(store.get()).toBeUndefined();
  });

  it("rejects a token that would break the file", () => {
    const store = createEnvFileTokenStore({ file: tempFile(), env: {} });

    expect(() => store.set("a\nB=1")).toThrow();
    expect(() => store.set("   ")).toThrow();
  });
});

describe("the memory token store", () => {
  it("holds a token for tests", () => {
    const store = createMemoryTokenStore("a");
    store.set("b");
    expect(store.get()).toBe("b");
    store.clear();
    expect(store.get()).toBeUndefined();
  });
});

describe("showing a token", () => {
  it("hides the middle of a long token", () => {
    const token = "sk-ant-oat01-abcdefghijklmnopqrstuvwxyz0123456789";
    const masked = displayToken(token);

    expect(masked).toBe("sk-ant-oat…6789");
    expect(masked).not.toContain("klmnop");
  });

  it("shows nothing of a short one", () => {
    expect(displayToken("short")).toBe("••••••••");
  });
});

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createEncryptedFileTokenStore, createEnvFileTokenStore, createMemoryTokenStore, displayToken, type TokenCipher } from "./token-store";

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

/** Stands in for Electron's safeStorage: reversible, and never the token in plain text. */
const fakeCipher: TokenCipher = {
  encrypt: async (text) => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    return Buffer.from(`sealed:${Buffer.from(text).toString("base64")}`);
  },
  decrypt: async (data) => {
    const text = data.toString();
    if (!text.startsWith("sealed:")) throw new Error("Cannot decrypt");
    return Buffer.from(text.slice("sealed:".length), "base64").toString();
  },
};

describe("the encrypted token store", () => {
  const tokenFile = () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "job-hunt-token-"));
    return path.join(dir, "nested", "claude-token.bin");
  };
  const loaded = async (file: string) => {
    const store = createEncryptedFileTokenStore({ file, cipher: fakeCipher });
    await store.load();
    return store;
  };

  it("has no token before one is saved", async () => {
    expect((await loaded(tokenFile())).get()).toBeUndefined();
  });

  it("refuses to answer before it has loaded, rather than say there is no token", () => {
    expect(() => createEncryptedFileTokenStore({ file: tokenFile(), cipher: fakeCipher }).get()).toThrow(/load/);
  });

  it("keeps a saved token encrypted on disk, for the next launch", async () => {
    const file = tokenFile();
    const store = await loaded(file);
    store.set("  sk-ant-oat01-secret \n");
    await store.saved();

    expect(fs.readFileSync(file, "utf8")).not.toContain("sk-ant-oat01-secret");
    expect((await loaded(file)).get()).toBe("sk-ant-oat01-secret");
  });

  it("returns a saved or replaced token at once, before it is written", async () => {
    const store = await loaded(tokenFile());
    store.set("first");
    expect(store.get()).toBe("first");
    store.set("second");
    expect(store.get()).toBe("second");
  });

  it("writes changes in the order they were made", async () => {
    const file = tokenFile();
    const store = await loaded(file);
    store.set("first");
    store.set("second");
    await store.saved();
    expect((await loaded(file)).get()).toBe("second");

    store.set("third");
    store.clear();
    await store.saved();
    expect((await loaded(file)).get()).toBeUndefined();
  });

  it("forgets the token, on disk too", async () => {
    const file = tokenFile();
    const store = await loaded(file);
    store.set("tok");
    await store.saved();

    store.clear();
    await store.saved();

    expect(store.get()).toBeUndefined();
    expect((await loaded(file)).get()).toBeUndefined();
  });

  it("clears with no token saved, harmlessly", async () => {
    const store = await loaded(tokenFile());
    store.clear();
    await expect(store.saved()).resolves.toBeUndefined();
    expect(store.get()).toBeUndefined();
  });

  it("treats a token it cannot decrypt (another Windows user, a reset keychain) as none", async () => {
    const file = tokenFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "garbage");

    expect((await loaded(file)).get()).toBeUndefined();
  });

  it("rejects a blank token or one with a line break", async () => {
    const store = await loaded(tokenFile());
    expect(() => store.set("  ")).toThrow();
    expect(() => store.set("a\nb")).toThrow();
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

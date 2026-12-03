import fs from "node:fs";
import path from "node:path";

/**
 * Where the user's Claude token (from `claude setup-token`) is kept. Every agent and the test call read it here, never
 * from `process.env`. The dev version writes `.env.local`; the Electron app sets one on `safeStorage`
 * (`createEncryptedFileTokenStore`). Each only has to implement these three methods.
 */
export type TokenStore = {
  /** The token, or undefined when there is none. */
  get(): string | undefined;
  /** Save the token; the next `get` returns it with no restart. Throws for a blank token or one with a line break. */
  set(token: string): void;
  /** Forget the token. */
  clear(): void;
};

const VARIABLE = "CLAUDE_CODE_OAUTH_TOKEN";

function cleanToken(token: string): string {
  const trimmed = token.trim();
  if (!trimmed) throw new Error("The token is blank.");
  if (/[\r\n]/.test(trimmed)) throw new Error("The token must be one line.");
  return trimmed;
}

/** A token store in memory, for tests. */
export function createMemoryTokenStore(token?: string): TokenStore {
  let current = token;
  return {
    get: () => current,
    set: (next) => void (current = cleanToken(next)),
    clear: () => void (current = undefined),
  };
}

/**
 * The dev token store: `CLAUDE_CODE_OAUTH_TOKEN` in `.env.local`, which Next loads at start, and in `env` (the
 * process's variables), which is its memory, so a change applies at once. `clear` leaves a token that `.env` sets
 * alone in the file, so it comes back at the next start.
 */
export function createEnvFileTokenStore({ file, env = process.env }: { file: string; env?: Record<string, string | undefined> }): TokenStore {
  const isLine = (line: string) => line.startsWith(`${VARIABLE}=`);
  const read = () => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "");
  return {
    get: () => env[VARIABLE]?.trim() || undefined,
    set(token) {
      const value = cleanToken(token);
      const lines = read().split("\n");
      if (lines.at(-1) === "") lines.pop();
      const at = lines.findIndex(isLine);
      if (at === -1) lines.push(`${VARIABLE}=${value}`);
      else lines[at] = `${VARIABLE}=${value}`;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, `${lines.join("\n")}\n`, { mode: 0o600 });
      env[VARIABLE] = value;
    },
    clear() {
      if (fs.existsSync(file)) {
        const lines = read().split("\n").filter((line) => !isLine(line));
        const rest = lines.join("\n");
        fs.writeFileSync(file, rest.trim() === "" ? "" : rest, { mode: 0o600 });
      }
      delete env[VARIABLE];
    },
  };
}

/** Encrypts the token at rest: Electron's `safeStorage` in the app (bound to the Windows user), a fake in tests. */
export type TokenCipher = {
  encrypt(text: string): Promise<Buffer>;
  /** Rejects when `data` cannot be decrypted. */
  decrypt(data: Buffer): Promise<string>;
};

/** A token store whose file is read once, at start, and written in the background. */
export type EncryptedFileTokenStore = TokenStore & {
  /** Read and decrypt the saved token; call once before the first `get`. */
  load(): Promise<void>;
  /** Resolves once every change made so far is on disk; rejects if the last write failed. */
  saved(): Promise<void>;
};

/**
 * The Electron app's token store: the token encrypted with `cipher` in `file`, under the app-data folder. The cipher
 * is asynchronous (safeStorage's synchronous API is deprecated) while `TokenStore` is not, so the token is decrypted
 * once by `load`, and `set` and `clear` take effect in memory at once and reach the file in order, in the background.
 * A file it cannot decrypt (written by another Windows user, say) counts as no token.
 */
export function createEncryptedFileTokenStore({ file, cipher }: { file: string; cipher: TokenCipher }): EncryptedFileTokenStore {
  let current: { token: string | undefined } | undefined;
  let writes: Promise<void> = Promise.resolve();
  const write = (change: () => Promise<void>) => {
    writes = writes.catch(() => undefined).then(change);
    writes.catch((error: unknown) => console.error("Could not save the Claude token", error));
  };
  return {
    async load() {
      let token: string | undefined;
      try {
        token = (await cipher.decrypt(await fs.promises.readFile(file))).trim() || undefined;
      } catch {
        // No file yet, or one this user cannot decrypt.
        token = undefined;
      }
      current = { token };
    },
    saved: () => writes,
    get() {
      if (!current) throw new Error("The token store has not been loaded yet.");
      return current.token;
    },
    set(token) {
      const value = cleanToken(token);
      current = { token: value };
      write(async () => {
        const sealed = await cipher.encrypt(value);
        await fs.promises.mkdir(path.dirname(file), { recursive: true });
        await fs.promises.writeFile(file, sealed, { mode: 0o600 });
      });
    },
    clear() {
      current = { token: undefined };
      write(() => fs.promises.rm(file, { force: true }));
    },
  };
}

const globalForTokens = globalThis as unknown as { jobHuntTokenStore?: TokenStore };

/** The app's token store: the dev version until the Electron shell sets its own with `setTokenStore`. */
export function getTokenStore(): TokenStore {
  globalForTokens.jobHuntTokenStore ??= createEnvFileTokenStore({ file: path.join(process.cwd(), ".env.local") });
  return globalForTokens.jobHuntTokenStore;
}

/** Use `store` as the app's token store (the Electron shell calls this at start). */
export function setTokenStore(store: TokenStore): void {
  globalForTokens.jobHuntTokenStore = store;
}

/** A token for display: its start and end, never the whole of it. */
export function displayToken(token: string): string {
  return token.length < 24 ? "••••••••" : `${token.slice(0, 10)}…${token.slice(-4)}`;
}

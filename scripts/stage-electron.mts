// Assemble the Electron app from `next build`'s standalone output, for `yarn electron` and `yarn dist`:
//   dist/stage/app     the Electron main process (electron/main.ts, bundled) and its package.json
//   dist/stage/server  the standalone Next server, its static files, migrations and fonts
// It leaves out what the packaged app must not ship (Playwright, the Agent SDK's bundled Claude Code, .env files)
// and checks that better-sqlite3 loads in Electron's Node.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { build } from "esbuild";

const root = process.cwd();
const standalone = path.join(root, ".next", "standalone");
const stage = path.join(root, "dist", "stage");
const appDir = path.join(stage, "app");
const serverDir = path.join(stage, "server");

function fail(message: string): never {
  console.error(`stage-electron: ${message}`);
  process.exit(1);
}

if (!fs.existsSync(path.join(standalone, "server.js"))) fail("no standalone build: run `next build` first (next.config sets output: \"standalone\").");

fs.rmSync(stage, { recursive: true, force: true });

// The standalone folder links Turbopack's hashed external names (better-sqlite3-<hash>) to node_modules; on Windows
// these are junctions with absolute targets, so copy what they point to instead.
fs.cpSync(standalone, serverDir, {
  recursive: true,
  dereference: true,
  filter: (source) => {
    const relative = path.relative(standalone, source);
    // .env files hold the developer's secrets; data/ is a developer database; dist/ is an earlier staging, traced in
    // along with its migrations folder; src/ is source the tracer follows from code that builds paths at run time
    // (instrumentation's trace, which outputFileTracingExcludes does not cover): it is compiled into the bundles.
    const top = relative.split(path.sep)[0];
    return !/^\.env/.test(top) && top !== "data" && top !== "dist" && top !== "src";
  },
});
fs.cpSync(path.join(root, ".next", "static"), path.join(serverDir, ".next", "static"), { recursive: true });
if (fs.existsSync(path.join(root, "public"))) fs.cpSync(path.join(root, "public"), path.join(serverDir, "public"), { recursive: true });
fs.rmSync(path.join(serverDir, "drizzle"), { recursive: true, force: true });
fs.cpSync(path.join(root, "drizzle"), path.join(serverDir, "drizzle"), { recursive: true });
const fontsFrom = path.join(root, "node_modules", "@fontsource", "carlito", "files");
const fontsTo = path.join(serverDir, "node_modules", "@fontsource", "carlito", "files");
fs.mkdirSync(fontsTo, { recursive: true });
for (const file of fs.readdirSync(fontsFrom).filter((name) => /^carlito-latin(-ext)?-(400|700)-normal\.woff2$/.test(name))) {
  fs.copyFileSync(path.join(fontsFrom, file), path.join(fontsTo, file));
}

// Traced in through the dev-only code paths (Playwright, and the electron package Playwright mentions), or the SDK's
// optional per-platform binary: never used by the packaged app.
const UNSHIPPED = /^(playwright|playwright-core|electron|claude-agent-sdk-(win32|darwin|linux)-.+)(-[0-9a-f]{16})?$/;
function prune(dir: string): void {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const full = path.join(dir, entry.name);
    if (path.basename(dir) === "node_modules" || path.basename(path.dirname(dir)) === "node_modules") {
      if (UNSHIPPED.test(entry.name)) {
        fs.rmSync(full, { recursive: true, force: true });
        continue;
      }
    }
    prune(full);
  }
}
prune(serverDir);

// better-sqlite3 ships Node-API prebuilds, which load in Electron's Node with no rebuild. Keep this machine's only.
const sqliteDir = path.join(serverDir, "node_modules", "better-sqlite3");
const target = `${process.platform}-${process.arch}`;
if (!fs.existsSync(path.join(sqliteDir, "prebuilds", `${target}.node`))) fail(`better-sqlite3 has no prebuild for ${target}.`);
for (const file of fs.readdirSync(path.join(sqliteDir, "prebuilds"))) {
  if (file !== `${target}.node`) fs.rmSync(path.join(sqliteDir, "prebuilds", file));
}
for (const unused of ["build", "deps", "src"]) fs.rmSync(path.join(sqliteDir, unused), { recursive: true, force: true });

// The Electron main process, with the shared modules it uses from src/ bundled in.
const appPackage = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as { version: string };
fs.mkdirSync(appDir, { recursive: true });
await build({
  entryPoints: [path.join(root, "electron", "main.ts")],
  outfile: path.join(appDir, "main.js"),
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  external: ["electron"],
  alias: { "@": path.join(root, "src") },
  logLevel: "warning",
});
fs.writeFileSync(
  path.join(appDir, "package.json"),
  `${JSON.stringify({ name: "job-hunt", productName: "Job Hunt", version: appPackage.version, description: "Tailored CVs and tracked job applications", author: "Job Hunt", main: "main.js" }, null, 2)}\n`,
);

// Checks: nothing unshipped is left, and the database driver works in Electron's Node.
const leftovers: string[] = [];
(function find(dir: string) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (UNSHIPPED.test(entry.name) && /node_modules/.test(dir)) leftovers.push(path.join(dir, entry.name));
    else find(path.join(dir, entry.name));
  }
})(serverDir);
if (leftovers.length) fail(`left in the packaged server:\n${leftovers.join("\n")}`);
if (fs.readdirSync(serverDir).some((name) => name.startsWith(".env"))) fail("an .env file was staged.");
if (fs.existsSync(path.join(serverDir, "src"))) fail("source files were staged (src/).");

const electronBinary = createRequire(import.meta.url)("electron") as unknown as string;
const probe = `const Database = require(${JSON.stringify(sqliteDir)}); const db = new Database(":memory:"); console.log(process.versions.electron + " " + db.prepare("select sqlite_version() as v").get().v);`;
const versions = execFileSync(electronBinary, ["-e", probe], { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, encoding: "utf8" }).trim();
console.log(`Staged in ${path.relative(root, stage)}: Electron ${versions.split(" ")[0]} loads better-sqlite3 (SQLite ${versions.split(" ")[1]}).`);

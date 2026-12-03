// Run by the release workflow before it builds: fails unless the pushed tag (GITHUB_REF_NAME, or the first argument)
// is v<package.json's version> and its commit is on origin/main. The checkout must have fetched main.
//   tsx scripts/check-release.mts [tag]
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { checkReleaseTag } from "./release-tag";

const tag = process.argv[2] ?? process.env.GITHUB_REF_NAME;
if (!tag) {
  console.error("check-release: no tag given (pass one, or set GITHUB_REF_NAME).");
  process.exit(1);
}
const { version } = JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8")) as { version: string };
// Exit 0: the tag's commit is an ancestor of (or is) main's tip; 1: it is not; anything else: git failed.
const ancestry = spawnSync("git", ["merge-base", "--is-ancestor", `${tag}^{commit}`, "origin/main"], { encoding: "utf8" });
if (ancestry.status !== 0 && ancestry.status !== 1) {
  console.error(`check-release: git could not compare ${tag} with origin/main: ${ancestry.stderr || ancestry.error}`);
  process.exit(1);
}

const problems = checkReleaseTag({ tag, version, onMain: ancestry.status === 0 });
for (const problem of problems) console.error(`check-release: ${problem}`);
if (problems.length) process.exit(1);
console.log(`check-release: ${tag} is on main and matches package.json; releasing ${version}.`);

/**
 * Whether a pushed tag may be released (.github/workflows/release.yml, through scripts/check-release.mts): it must be
 * `v` followed by package.json's version, which is the version the installer and `latest.yml` carry, and its commit
 * must be on main. Returns the reasons it may not; none means it may.
 */
export function checkReleaseTag({ tag, version, onMain }: { tag: string; version: string; onMain: boolean }): string[] {
  const problems: string[] = [];
  if (tag !== `v${version}`) problems.push(`The tag ${tag} does not match package.json's version ${version}: tag v${version}, or change the version.`);
  if (!onMain) problems.push(`The tag ${tag} is on a commit that is not on main: only commits on main are released.`);
  return problems;
}

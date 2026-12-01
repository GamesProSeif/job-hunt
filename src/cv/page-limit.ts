/**
 * The page limit rule: a CV version may render to at most its user's page limit (see GLOSSARY.md). Free of the
 * database so the browser can use it too; the stored setting is in `@/settings/page-limit`. Cover letters keep their
 * own one-page rule.
 */

/** The page limits a user can choose from. */
export const PAGE_LIMITS = [1, 2] as const;
/** The most pages a CV version may render to. */
export type PageLimit = (typeof PAGE_LIMITS)[number];

export const DEFAULT_PAGE_LIMIT: PageLimit = 1;

/** "1 page", "2 pages". */
export function pagesLabel(count: number): string {
  return `${count} ${count === 1 ? "page" : "pages"}`;
}

/** Why a CV of `pageCount` pages breaks the page limit, in plain words; null when it is within it. */
export function pageLimitProblem(pageCount: number, pageLimit: PageLimit): string | null {
  return pageCount > pageLimit ? `The CV runs to ${pagesLabel(pageCount)}; the page limit is ${pagesLabel(pageLimit)}.` : null;
}

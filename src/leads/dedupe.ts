/** Query parameters that only track where a click came from, so two URLs differing in them are the same posting. */
const TRACKING_PARAMS = /^(utm_.*|ref|referrer|source|src|gh_src|lever-source|lever-origin|fbclid|gclid|trk)$/i;

/**
 * A posting URL normalised for de-duplication: no scheme, "www.", fragment, tracking parameters or trailing slash,
 * a lower-case host and sorted query parameters. Meaningful parameters (e.g. Greenhouse's `gh_jid`) are kept.
 */
export function urlKey(postingUrl: string): string {
  const url = new URL(postingUrl);
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const path = url.pathname.replace(/\/+$/, "");
  const params = [...url.searchParams].filter(([name]) => !TRACKING_PARAMS.test(name)).sort(([a], [b]) => a.localeCompare(b));
  const query = params.length ? `?${new URLSearchParams(params).toString()}` : "";
  return `${host}${url.port ? `:${url.port}` : ""}${path}${query}`;
}

const LEGAL_SUFFIXES = /\b(inc|incorporated|llc|ltd|limited|gmbh|bv|sa|sas|plc|co|corp|corporation)\b/g;

function words(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/** A company name normalised for matching: case, punctuation and legal suffixes ("Inc.", "GmbH") ignored. */
export function companyKey(company: string): string {
  return words(words(company).replace(LEGAL_SUFFIXES, ""));
}

/** Company and role normalised for de-duplication. */
export function companyRoleKey(company: string, role: string): string {
  return `${companyKey(company)}|${words(role)}`;
}

import { DEFAULT_SEARCH_PREFERENCES, type SearchPreferences } from "./preferences";

/** Search preferences that pass validation and that a leads search can run with, for tests. */
export const sampleSearchPreferences: SearchPreferences = {
  ...DEFAULT_SEARCH_PREFERENCES,
  targetRoles: ["AI Engineer"],
  locationTargets: [{ kind: "remote", worldwide: true, regions: [], countries: [] }],
};

import { createCvVersionFromMasterProfile } from "@/cv/master-profile";
import { getCvVersion, type CvVersion } from "@/cv/versions";
import type { Db } from "@/db/client";
import { searchPreferences } from "@/db/schema";
import { DEFAULT_SEARCH_PREFERENCES, getSearchPreferences } from "@/leads/preferences";

/** The default CV version (`baseCvVersionId` of the search preferences), if there is one. */
export function getDefaultCvVersion(db: Db): CvVersion | undefined {
  const id = getSearchPreferences(db).baseCvVersionId;
  return id === null ? undefined : getCvVersion(db, id);
}

/**
 * The default CV version, copying the master profile into a new CV version and making it the default when there is
 * none: the first one is made in setup. It never makes a second one. Throws `NoMasterProfileError` when there is
 * nothing to copy from.
 */
export function ensureDefaultCvVersion(db: Db): { version: CvVersion; created: boolean } {
  return db.transaction((tx) => {
    const existing = getDefaultCvVersion(tx);
    if (existing) return { version: existing, created: false };
    const version = createCvVersionFromMasterProfile(tx, { name: "Default CV" });
    // Only the default changes; before preferences are saved the row starts from the defaults.
    const preferences = { ...DEFAULT_SEARCH_PREFERENCES, ...getSearchPreferences(tx), baseCvVersionId: version.id, updatedAt: new Date() };
    tx.insert(searchPreferences).values({ id: 1, ...preferences }).onConflictDoUpdate({ target: searchPreferences.id, set: { baseCvVersionId: version.id, updatedAt: preferences.updatedAt } }).run();
    return { version, created: true };
  });
}


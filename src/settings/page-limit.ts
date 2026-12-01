import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { settings } from "@/db/schema";
import { DEFAULT_PAGE_LIMIT, PAGE_LIMITS, pagesLabel, type PageLimit } from "@/cv/page-limit";

const KEY = "pageLimit";

const pageLimitSchema = z.literal(PAGE_LIMITS, {
  error: `A CV can be limited to ${PAGE_LIMITS.map(pagesLabel).join(" or ")}.`,
});

/** The page limit is not 1 or 2. Nothing was saved. */
export class PageLimitValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PageLimitValidationError";
  }
}

/** The most pages the user's CVs may render to: what they set, or `DEFAULT_PAGE_LIMIT`. */
export function getPageLimit(db: Db): PageLimit {
  const row = db.select({ value: settings.value }).from(settings).where(eq(settings.key, KEY)).get();
  const parsed = pageLimitSchema.safeParse(row?.value);
  return parsed.success ? parsed.data : DEFAULT_PAGE_LIMIT;
}

/** Set the most pages the user's CVs may render to. Throws `PageLimitValidationError` unless 1 or 2. */
export function setPageLimit(db: Db, limit: number): void {
  const parsed = pageLimitSchema.safeParse(limit);
  if (!parsed.success) throw new PageLimitValidationError(parsed.error.issues[0].message);
  db.insert(settings)
    .values({ key: KEY, value: parsed.data })
    .onConflictDoUpdate({ target: settings.key, set: { value: parsed.data, updatedAt: new Date() } })
    .run();
}


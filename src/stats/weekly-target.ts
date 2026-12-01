import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { settings } from "@/db/schema";

/** The plan's low end: 15 to 25 tailored applications a week. */
export const DEFAULT_WEEKLY_TARGET = 15;
/** The most applications a week the target can be: a guard against typos, far above the plan. */
export const MAX_WEEKLY_TARGET = 200;

const KEY = "weeklyTarget";

const weeklyTargetSchema = z
  .number({ error: "Enter a whole number." })
  .int("Enter a whole number.")
  .min(1, "Aim for at least 1 application a week.")
  .max(MAX_WEEKLY_TARGET, `Keep it to ${MAX_WEEKLY_TARGET} or fewer a week.`);

/** The weekly target is not a whole number from 1 to `MAX_WEEKLY_TARGET`. Nothing was saved. */
export class WeeklyTargetValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WeeklyTargetValidationError";
  }
}

/** How many applications a week the user aims for: what they set, or `DEFAULT_WEEKLY_TARGET`. */
export function getWeeklyTarget(db: Db): number {
  const row = db.select({ value: settings.value }).from(settings).where(eq(settings.key, KEY)).get();
  const parsed = weeklyTargetSchema.safeParse(row?.value);
  return parsed.success ? parsed.data : DEFAULT_WEEKLY_TARGET;
}

/** Set how many applications a week the user aims for. Throws `WeeklyTargetValidationError` unless a whole number from 1 to `MAX_WEEKLY_TARGET`. */
export function setWeeklyTarget(db: Db, target: number): void {
  const parsed = weeklyTargetSchema.safeParse(target);
  if (!parsed.success) throw new WeeklyTargetValidationError(parsed.error.issues[0].message);
  db.insert(settings)
    .values({ key: KEY, value: parsed.data })
    .onConflictDoUpdate({ target: settings.key, set: { value: parsed.data, updatedAt: new Date() } })
    .run();
}

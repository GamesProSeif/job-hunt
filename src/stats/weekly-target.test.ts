import { beforeEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "@/db/client";
import { getDashboardStats } from "./stats";
import { DEFAULT_WEEKLY_TARGET, getWeeklyTarget, setWeeklyTarget, WeeklyTargetValidationError } from "./weekly-target";

let db: Db;
beforeEach(() => {
  db = openDb(":memory:");
});

describe("weekly target", () => {
  it("starts at the plan's 15 applications a week", () => {
    expect(DEFAULT_WEEKLY_TARGET).toBe(15);
    expect(getWeeklyTarget(db)).toBe(15);
    expect(getDashboardStats(db, { today: "2026-12-02" }).weeklyTarget).toBe(15);
  });

  it("keeps the target the user sets, for the dashboard too", () => {
    setWeeklyTarget(db, 25);
    setWeeklyTarget(db, 20);

    expect(getWeeklyTarget(db)).toBe(20);
    expect(getDashboardStats(db, { today: "2026-12-02" }).weeklyTarget).toBe(20);
  });

  it.each([0, -3, 2.5, Number.NaN, 1000])("refuses %s, keeping the target it had", (target) => {
    setWeeklyTarget(db, 20);

    expect(() => setWeeklyTarget(db, target)).toThrow(WeeklyTargetValidationError);
    expect(getWeeklyTarget(db)).toBe(20);
  });
});

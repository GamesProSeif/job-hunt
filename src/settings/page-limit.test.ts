import { beforeEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "@/db/client";
import { DEFAULT_PAGE_LIMIT } from "@/cv/page-limit";
import { getPageLimit, PageLimitValidationError, setPageLimit } from "./page-limit";

let db: Db;
beforeEach(() => {
  db = openDb(":memory:");
});

describe("page limit", () => {
  it("is one page until the user sets it", () => {
    expect(DEFAULT_PAGE_LIMIT).toBe(1);
    expect(getPageLimit(db)).toBe(1);
  });

  it("keeps the limit the user sets", () => {
    setPageLimit(db, 2);
    expect(getPageLimit(db)).toBe(2);
    setPageLimit(db, 1);
    expect(getPageLimit(db)).toBe(1);
  });

  it.each([0, 3, 1.5, -1, Number.NaN])("refuses %s, keeping the limit it had", (limit) => {
    setPageLimit(db, 2);
    expect(() => setPageLimit(db, limit)).toThrow(PageLimitValidationError);
    expect(getPageLimit(db)).toBe(2);
  });
});

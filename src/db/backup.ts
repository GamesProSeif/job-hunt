import { getTableName, is } from "drizzle-orm";
import { SQLiteTable } from "drizzle-orm/sqlite-core";
import type { Db } from "./client";
import * as schema from "./schema";

/** Every row of every table, keyed by table name. Dates are serialised as ISO strings by `JSON.stringify`. */
export type Backup = { exportedAt: Date; tables: Record<string, unknown[]> };

/** Every table in the schema: a table added to `schema.ts` is backed up without changes here. */
const TABLES = (Object.values(schema) as unknown[]).filter((value): value is SQLiteTable => is(value, SQLiteTable));

/** A full copy of the database's data, for backing it up as JSON (the database itself is not in git). */
export function exportBackup(db: Db, exportedAt = new Date()): Backup {
  return {
    exportedAt,
    tables: Object.fromEntries(TABLES.map((table) => [getTableName(table), db.select().from(table).all()])),
  };
}

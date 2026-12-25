import { Database } from "bun:sqlite";
import path from "node:path";
import { drizzle, type BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import { ensureDataDirs, getDbPath } from "../config";
import { backfillColabShotRuns } from "./backfillColabUsage";
import { backfillProjectCast } from "./backfillProjectCast";
import { migrateLegacyStoryboards } from "./migrateStoryboard";
import * as schema from "./schema";

export type AppDb = BunSQLiteDatabase<typeof schema>;

export interface DbContext {
  sqlite: Database;
  db: AppDb;
}

const MIGRATIONS_FOLDER = path.resolve(import.meta.dir, "../../drizzle");

export function createDb(dbPath?: string): DbContext {
  ensureDataDirs();
  const target = dbPath ?? getDbPath();
  const sqlite = new Database(target, { create: true });
  // DELETE (not WAL) so db.sqlite is self-contained and safe to commit to git.
  sqlite.exec("PRAGMA journal_mode = DELETE;");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  migrateLegacyStoryboards(db);
  backfillProjectCast(db);
  backfillColabShotRuns(db);
  return { sqlite, db };
}

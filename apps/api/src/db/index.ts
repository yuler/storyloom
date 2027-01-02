import { Database } from "bun:sqlite";
import { createClient, type Client } from "@libsql/client/web";
import path from "node:path";
import { drizzle as drizzleBun } from "drizzle-orm/bun-sqlite";
import { migrate as migrateBun } from "drizzle-orm/bun-sqlite/migrator";
import type { LibSQLDatabase } from "drizzle-orm/libsql";
import { drizzle as drizzleLibsql } from "drizzle-orm/libsql/web";
import { migrate as migrateLibsql } from "drizzle-orm/libsql/migrator";
import { ensureDataDirs, getDatabaseConfig } from "../config";
import { backfillColabShotRuns } from "./backfillColabUsage";
import { backfillProjectCast } from "./backfillProjectCast";
import { migrateEpisodeScenes } from "./migrateScenes";
import { migrateLegacyStoryboards } from "./migrateStoryboard";
import * as schema from "./schema";

export type AppDb = LibSQLDatabase<typeof schema>;

export interface DbContext {
  driver: "local" | "turso";
  db: AppDb;
  sqlite?: Database;
  libsql?: Client;
  close: () => void;
}

const MIGRATIONS_FOLDER = path.resolve(import.meta.dir, "../../drizzle");

export async function createDb(
  dbPath?: string,
  opts?: { skipDataMigrations?: boolean }
): Promise<DbContext> {
  const cfg = getDatabaseConfig(dbPath);

  if (cfg.driver === "turso") {
    const client = createClient({
      url: cfg.url,
      authToken: cfg.authToken,
    });
    const db = drizzleLibsql(client, { schema });
    await migrateLibsql(db, { migrationsFolder: MIGRATIONS_FOLDER });
    if (!opts?.skipDataMigrations) {
      await migrateLegacyStoryboards(db);
      await migrateEpisodeScenes(db);
      await backfillProjectCast(db);
      await backfillColabShotRuns(db);
    }
    return {
      driver: "turso",
      db,
      libsql: client,
      close: () => client.close(),
    };
  }

  ensureDataDirs();
  const sqlite = new Database(cfg.dbPath, { create: true });
  // DELETE (not WAL) so db.sqlite is self-contained and safe to commit to git.
  sqlite.exec("PRAGMA journal_mode = DELETE;");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  sqlite.exec("PRAGMA busy_timeout = 5000;");
  const bunDb = drizzleBun(sqlite, { schema });
  migrateBun(bunDb, { migrationsFolder: MIGRATIONS_FOLDER });
  const db = bunDb as unknown as AppDb;
  if (!opts?.skipDataMigrations) {
    await migrateLegacyStoryboards(db);
    await migrateEpisodeScenes(db);
    await backfillProjectCast(db);
    await backfillColabShotRuns(db);
  }
  return {
    driver: "local",
    db,
    sqlite,
    close: () => sqlite.close(),
  };
}

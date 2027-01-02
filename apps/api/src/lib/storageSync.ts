import { eq } from "drizzle-orm";
import {
  getAssetsDir,
  getDatabaseConfig,
  getDbPath,
  getS3AssetStorageConfig,
} from "../config";
import { createDb, type AppDb, type DbContext } from "../db";
import {
  appSettings,
  assets,
  characterImages,
  characterOutfits,
  characters,
  colabShotRuns,
  episodes,
  generations,
  projectAssetImages,
  projectAssets,
  projects,
  runs,
  scenes,
  shots,
  tasks,
  textModelCalls,
} from "../db/schema";
import {
  createLocalAssetStore,
  createS3AssetStore,
  type AssetStore,
} from "./assetStore";

export type SyncDirection = "push" | "pull";
export type SyncScope = "auto" | "all" | "db" | "assets";

export interface TableSyncSummary {
  table: string;
  sourceCount: number;
  inserted: number;
  updated?: number;
  skipped: number;
}

export interface AssetsSyncSummary {
  total: number;
  totalBytes: number;
  transferred: number;
  skipped: number;
  missingInSource: number;
  transferredBytes: number;
  durationMs: number;
  avgBytesPerSec: number;
}

export interface AssetSyncProgress {
  phase: "plan" | "transfer";
  done: number;
  total: number;
  pendingCount: number;
  pendingBytes: number;
  skippedCount: number;
  transferredCount: number;
  transferredBytes: number;
  elapsedMs: number;
  bytesPerSec: number;
}

export interface StorageSyncResult {
  direction: SyncDirection;
  scope: SyncScope;
  dryRun: boolean;
  db: TableSyncSummary[] | null;
  assets: AssetsSyncSummary | null;
}

/** Parent-before-child topological order respecting foreign keys. */
const ORDERED_TABLES = [
  { name: "assets", table: assets, pk: "id", hasUpdatedAt: false },
  { name: "characters", table: characters, pk: "id", hasUpdatedAt: true },
  { name: "character_outfits", table: characterOutfits, pk: "id", hasUpdatedAt: true },
  { name: "character_images", table: characterImages, pk: "id", hasUpdatedAt: false },
  { name: "projects", table: projects, pk: "id", hasUpdatedAt: true },
  { name: "project_assets", table: projectAssets, pk: "id", hasUpdatedAt: true },
  { name: "project_asset_images", table: projectAssetImages, pk: "id", hasUpdatedAt: false },
  { name: "episodes", table: episodes, pk: "id", hasUpdatedAt: true },
  { name: "scenes", table: scenes, pk: "id", hasUpdatedAt: true },
  { name: "shots", table: shots, pk: "id", hasUpdatedAt: true },
  { name: "runs", table: runs, pk: "id", hasUpdatedAt: false },
  { name: "generations", table: generations, pk: "id", hasUpdatedAt: false },
  { name: "tasks", table: tasks, pk: "id", hasUpdatedAt: true },
  { name: "colab_shot_runs", table: colabShotRuns, pk: "id", hasUpdatedAt: false },
  { name: "text_model_calls", table: textModelCalls, pk: "id", hasUpdatedAt: false },
  { name: "app_settings", table: appSettings, pk: "key", hasUpdatedAt: false },
] as const;

const INSERT_CHUNK_SIZE = 50;

function shouldUpdateRow(
  tableName: string,
  hasUpdatedAt: boolean,
  source: Record<string, unknown>,
  target: Record<string, unknown>
): boolean {
  if (hasUpdatedAt) {
    const sAt = typeof source.updatedAt === "string" ? source.updatedAt : "";
    const tAt = typeof target.updatedAt === "string" ? target.updatedAt : "";
    return sAt > tAt;
  }
  if (tableName === "assets" || tableName === "colab_shot_runs" || tableName === "text_model_calls") {
    return false;
  }
  return JSON.stringify(source) !== JSON.stringify(target);
}

export async function syncDatabases(
  sourceDb: AppDb,
  targetDb: AppDb,
  dryRun: boolean,
  opts?: { insertOnly?: boolean }
): Promise<TableSyncSummary[]> {
  const summaries: TableSyncSummary[] = [];
  const insertOnly = Boolean(opts?.insertOnly);

  for (const entry of ORDERED_TABLES) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const table = entry.table as any;
    const pkField = entry.pk;
    const pkCol = table[pkField];
    const sourceRows = (await sourceDb.select().from(table)) as Array<
      Record<string, unknown>
    >;
    const targetRows = (await targetDb.select().from(table)) as Array<
      Record<string, unknown>
    >;
    const targetByPk = new Map<string, Record<string, unknown>>(
      targetRows.map((r) => [String(r[pkField]), r])
    );

    const toInsert: Array<Record<string, unknown>> = [];
    const toUpdate: Array<Record<string, unknown>> = [];

    for (const row of sourceRows) {
      const key = String(row[pkField]);
      const existing = targetByPk.get(key);
      if (!existing) {
        toInsert.push(row);
      } else if (
        !insertOnly &&
        shouldUpdateRow(entry.name, entry.hasUpdatedAt, row, existing)
      ) {
        toUpdate.push(row);
      }
    }

    if (!dryRun && toInsert.length > 0) {
      for (let i = 0; i < toInsert.length; i += INSERT_CHUNK_SIZE) {
        const chunk = toInsert.slice(i, i + INSERT_CHUNK_SIZE);
        await targetDb.insert(table).values(chunk).onConflictDoNothing();
      }
    }

    if (!dryRun && toUpdate.length > 0) {
      for (const row of toUpdate) {
        const key = String(row[pkField]);
        const patch = { ...row };
        delete patch[pkField];
        await targetDb.update(table).set(patch).where(eq(pkCol, key));
      }
    }

    summaries.push({
      table: entry.name,
      sourceCount: sourceRows.length,
      inserted: toInsert.length,
      ...(toUpdate.length > 0 ? { updated: toUpdate.length } : {}),
      skipped: sourceRows.length - toInsert.length - toUpdate.length,
    });
  }

  return summaries;
}

const ASSET_SYNC_CONCURRENCY = 12;

export async function syncAssetFiles(
  sourceDb: AppDb,
  sourceStore: AssetStore,
  targetStore: AssetStore,
  dryRun: boolean,
  onProgress?: (progress: AssetSyncProgress) => void
): Promise<AssetsSyncSummary> {
  const assetRows = await sourceDb.select().from(assets);
  const totalBytes = assetRows.reduce((sum, r) => sum + Math.max(0, r.size), 0);
  const summary: AssetsSyncSummary = {
    total: assetRows.length,
    totalBytes,
    transferred: 0,
    skipped: 0,
    missingInSource: 0,
    transferredBytes: 0,
    durationMs: 0,
    avgBytesPerSec: 0,
  };

  const existingTargetKeys = targetStore.listKeys
    ? await targetStore.listKeys()
    : null;

  const pendingRows = existingTargetKeys
    ? assetRows.filter((r) => !existingTargetKeys.has(r.relPath))
    : assetRows;
  const preSkipped = assetRows.length - pendingRows.length;
  summary.skipped = preSkipped;
  const pendingBytes = pendingRows.reduce(
    (sum, r) => sum + Math.max(0, r.size),
    0
  );

  onProgress?.({
    phase: "plan",
    done: 0,
    total: assetRows.length,
    pendingCount: pendingRows.length,
    pendingBytes,
    skippedCount: preSkipped,
    transferredCount: 0,
    transferredBytes: 0,
    elapsedMs: 0,
    bytesPerSec: 0,
  });

  const startedAt = Date.now();
  let cursor = 0;
  let completed = 0;

  const emitTransfer = () => {
    const elapsedMs = Math.max(1, Date.now() - startedAt);
    onProgress?.({
      phase: "transfer",
      done: completed,
      total: pendingRows.length,
      pendingCount: pendingRows.length,
      pendingBytes,
      skippedCount: summary.skipped,
      transferredCount: summary.transferred,
      transferredBytes: summary.transferredBytes,
      elapsedMs,
      bytesPerSec: Math.round((summary.transferredBytes * 1000) / elapsedMs),
    });
  };

  async function worker() {
    while (cursor < pendingRows.length) {
      const row = pendingRows[cursor++]!;
      const alreadyExists = existingTargetKeys
        ? false
        : await targetStore.exists(row.relPath);
      if (alreadyExists) {
        summary.skipped += 1;
      } else if (dryRun) {
        if (await sourceStore.exists(row.relPath)) {
          summary.transferred += 1;
          summary.transferredBytes += row.size;
        } else {
          summary.missingInSource += 1;
        }
      } else {
        const bytes = await sourceStore.readBytes(row.relPath);
        if (!bytes) {
          summary.missingInSource += 1;
        } else {
          await targetStore.put(row.relPath, bytes, row.mimeType);
          summary.transferred += 1;
          summary.transferredBytes += bytes.byteLength;
        }
      }
      completed += 1;
      emitTransfer();
    }
  }

  if (pendingRows.length > 0) {
    const workers = Array.from(
      { length: Math.min(ASSET_SYNC_CONCURRENCY, pendingRows.length) },
      () => worker()
    );
    await Promise.all(workers);
  }

  summary.durationMs = Math.max(1, Date.now() - startedAt);
  summary.avgBytesPerSec = Math.round(
    (summary.transferredBytes * 1000) / summary.durationMs
  );

  return summary;
}

export async function runStorageSync(options: {
  direction: SyncDirection;
  scope?: SyncScope;
  dryRun?: boolean;
  insertOnly?: boolean;
  localDbPath?: string;
  localAssetsDir?: string;
  onAssetProgress?: (progress: AssetSyncProgress) => void;
}): Promise<StorageSyncResult> {
  const direction = options.direction;
  const requestedScope: SyncScope = options.scope ?? "auto";
  const dryRun = Boolean(options.dryRun);

  const dbCfg = getDatabaseConfig();
  const s3Cfg = getS3AssetStorageConfig();

  let scope: "all" | "db" | "assets";
  if (requestedScope === "auto") {
    const hasDb = dbCfg.driver === "turso";
    const hasAssets = s3Cfg !== null;
    if (!hasDb && !hasAssets) {
      throw new Error(
        "No cloud storage backend is configured. Set TURSO_DATABASE_URL and/or S3_* variables in .env."
      );
    }
    scope = hasDb && hasAssets ? "all" : hasDb ? "db" : "assets";
  } else {
    scope = requestedScope;
  }

  const needDb = scope === "all" || scope === "db";
  const needAssets = scope === "all" || scope === "assets";

  if (needDb && dbCfg.driver !== "turso") {
    throw new Error(
      "Cloud database (TURSO_DATABASE_URL) is not configured. Configure Turso or pass --scope assets."
    );
  }
  if (needAssets && !s3Cfg) {
    throw new Error(
      "Cloud S3 storage (S3_ENDPOINT/S3_BUCKET/S3_ACCESS_KEY_ID/S3_SECRET_ACCESS_KEY) is not configured. Configure S3 or pass --scope db."
    );
  }

  let localCtx: DbContext | null = null;
  let remoteCtx: DbContext | null = null;

  try {
    const localDbTarget = options.localDbPath ?? getDbPath();
    localCtx = await createDb(localDbTarget, {
      skipDataMigrations: direction === "pull",
    });
    if (needDb || (needAssets && dbCfg.driver === "turso")) {
      remoteCtx = await createDb(undefined, {
        skipDataMigrations: direction === "push",
      });
    }

    let dbResult: TableSyncSummary[] | null = null;
    if (needDb && remoteCtx) {
      const sourceDb = direction === "push" ? localCtx.db : remoteCtx.db;
      const targetDb = direction === "push" ? remoteCtx.db : localCtx.db;
      dbResult = await syncDatabases(sourceDb, targetDb, dryRun, {
        insertOnly: options.insertOnly,
      });
    }

    let assetsResult: AssetsSyncSummary | null = null;
    if (needAssets && s3Cfg) {
      const localStore = createLocalAssetStore(
        options.localAssetsDir ?? getAssetsDir()
      );
      const remoteStore = createS3AssetStore(s3Cfg);
      const sourceDb =
        direction === "push"
          ? localCtx.db
          : (remoteCtx?.db ?? localCtx.db);
      const sourceStore = direction === "push" ? localStore : remoteStore;
      const targetStore = direction === "push" ? remoteStore : localStore;
      assetsResult = await syncAssetFiles(
        sourceDb,
        sourceStore,
        targetStore,
        dryRun,
        options.onAssetProgress
      );
    }

    return {
      direction,
      scope,
      dryRun,
      db: dbResult,
      assets: assetsResult,
    };
  } finally {
    localCtx?.close();
    remoteCtx?.close();
  }
}

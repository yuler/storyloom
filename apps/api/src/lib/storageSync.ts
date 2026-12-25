import {
  getAssetStorageConfig,
  getAssetsDir,
  getDatabaseConfig,
  getDbPath,
} from "../config";
import { createDb, type AppDb, type DbContext } from "../db";
import {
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
  { name: "assets", table: assets },
  { name: "characters", table: characters },
  { name: "character_outfits", table: characterOutfits },
  { name: "character_images", table: characterImages },
  { name: "projects", table: projects },
  { name: "project_assets", table: projectAssets },
  { name: "project_asset_images", table: projectAssetImages },
  { name: "episodes", table: episodes },
  { name: "shots", table: shots },
  { name: "runs", table: runs },
  { name: "generations", table: generations },
  { name: "tasks", table: tasks },
  { name: "colab_shot_runs", table: colabShotRuns },
  { name: "text_model_calls", table: textModelCalls },
] as const;

const INSERT_CHUNK_SIZE = 50;

export async function syncDatabases(
  sourceDb: AppDb,
  targetDb: AppDb,
  dryRun: boolean
): Promise<TableSyncSummary[]> {
  const summaries: TableSyncSummary[] = [];

  for (const entry of ORDERED_TABLES) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const table = entry.table as any;
    const sourceRows = (await sourceDb.select().from(table)) as Array<{
      id: string;
    }>;
    const targetIdRows = (await targetDb
      .select({ id: table.id })
      .from(table)) as Array<{ id: string }>;
    const targetIds = new Set(targetIdRows.map((r) => r.id));

    const toInsert = sourceRows.filter((r) => !targetIds.has(r.id));
    if (!dryRun && toInsert.length > 0) {
      for (let i = 0; i < toInsert.length; i += INSERT_CHUNK_SIZE) {
        const chunk = toInsert.slice(i, i + INSERT_CHUNK_SIZE);
        await targetDb.insert(table).values(chunk).onConflictDoNothing();
      }
    }

    summaries.push({
      table: entry.name,
      sourceCount: sourceRows.length,
      inserted: toInsert.length,
      skipped: sourceRows.length - toInsert.length,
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
  localDbPath?: string;
  localAssetsDir?: string;
  onAssetProgress?: (progress: AssetSyncProgress) => void;
}): Promise<StorageSyncResult> {
  const direction = options.direction;
  const requestedScope: SyncScope = options.scope ?? "auto";
  const dryRun = Boolean(options.dryRun);

  const dbCfg = getDatabaseConfig();
  const assetCfg = getAssetStorageConfig();

  let scope: "all" | "db" | "assets";
  if (requestedScope === "auto") {
    const hasDb = dbCfg.driver === "turso";
    const hasAssets = assetCfg.driver === "s3";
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
  if (needAssets && assetCfg.driver !== "s3") {
    throw new Error(
      "Cloud S3 storage (S3_ENDPOINT/S3_BUCKET/S3_ACCESS_KEY_ID/S3_SECRET_ACCESS_KEY) is not configured. Configure S3 or pass --scope db."
    );
  }

  let localCtx: DbContext | null = null;
  let remoteCtx: DbContext | null = null;

  try {
    const localDbTarget = options.localDbPath ?? getDbPath();
    localCtx = await createDb(localDbTarget);
    if (needDb || (needAssets && dbCfg.driver === "turso")) {
      remoteCtx = await createDb();
    }

    let dbResult: TableSyncSummary[] | null = null;
    if (needDb && remoteCtx) {
      const sourceDb = direction === "push" ? localCtx.db : remoteCtx.db;
      const targetDb = direction === "push" ? remoteCtx.db : localCtx.db;
      dbResult = await syncDatabases(sourceDb, targetDb, dryRun);
    }

    let assetsResult: AssetsSyncSummary | null = null;
    if (needAssets && assetCfg.driver === "s3") {
      const localStore = createLocalAssetStore(
        options.localAssetsDir ?? getAssetsDir()
      );
      const remoteStore = createS3AssetStore(assetCfg);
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

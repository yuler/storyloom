import type {
  StorageCleanupAction,
  StorageCleanupResult,
  StorageStatsResponse,
} from "@storyloom/shared";
import type { Command } from "commander";
import { CliError, type ApiClient, type CliRuntime } from "../client";
import { requireConfirmation } from "../confirm";
import { emitResult } from "../io";

interface StorageStatus {
  dbDriver: "local" | "turso";
  assetDriver: "local" | "s3";
  machineId: string;
  s3Bucket?: string;
  s3Prefix?: string;
  s3PublicUrlConfigured?: boolean;
}

interface StorageSyncResult {
  direction: "push" | "pull";
  scope: "all" | "db" | "assets";
  dryRun: boolean;
  db: Array<{
    table: string;
    sourceCount: number;
    inserted: number;
    skipped: number;
  }> | null;
  assets: {
    total: number;
    transferred: number;
    skipped: number;
    missingInSource: number;
    transferredBytes: number;
  } | null;
}

function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes)) return "-";
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return idx === 0 ? `${Math.round(value)} B` : `${value.toFixed(2)} ${units[idx]}`;
}

function formatSyncSummary(res: StorageSyncResult): string {
  const mode = res.dryRun ? " (dry-run)" : "";
  const lines = [`Storage ${res.direction}${mode} [scope=${res.scope}]`];
  if (res.db) {
    const totalInserted = res.db.reduce((sum, t) => sum + t.inserted, 0);
    const totalSkipped = res.db.reduce((sum, t) => sum + t.skipped, 0);
    lines.push(
      `  DB: ${totalInserted} rows to insert, ${totalSkipped} already present`
    );
  }
  if (res.assets) {
    const mb = (res.assets.transferredBytes / (1024 * 1024)).toFixed(2);
    lines.push(
      `  Assets: ${res.assets.transferred} transferred (${mb} MB), ${res.assets.skipped} skipped, ${res.assets.missingInSource} missing`
    );
  }
  return lines.join("\n");
}

function formatStatsSummary(data: StorageStatsResponse): string {
  const s = data.summary;
  const lines = [
    `Storage Stats (${data.aux.assetDriver}${data.aux.s3Bucket ? `:${data.aux.s3Bucket}` : ""})`,
    `  Total:       ${formatBytes(s.totalBytes)} (${s.fileCount} files)`,
    `  Reclaimable: ${formatBytes(s.reclaimableBytes)} (historical ${formatBytes(s.historicalVideoBytes)}, discarded ${formatBytes(s.discardedVideoBytes)}, orphans ${formatBytes(s.orphanBytes)})`,
    `  Projects:    ${formatBytes(s.projectBytes)} (${data.projects.length} projects)`,
    `  Characters:  ${formatBytes(s.characterBytes)} (${data.characters.length} characters)`,
    `  Orphans:     ${formatBytes(s.orphanBytes)} (db ${s.dbOrphanCount}, storage ${s.storageOrphanCount})`,
  ];
  if (data.aux.dbBytes !== null) {
    lines.push(`  SQLite DB:   ${formatBytes(data.aux.dbBytes)}`);
  }
  if (data.aux.localCacheBytes !== null) {
    lines.push(`  Local Cache: ${formatBytes(data.aux.localCacheBytes)}`);
  }
  if (data.projects.length > 0) {
    lines.push("  Top Projects:");
    for (const p of data.projects.slice(0, 8)) {
      lines.push(
        `    - ${p.projectName} (${p.projectId}): ${formatBytes(p.totalBytes)} | reclaimable ${formatBytes(p.reclaimableBytes)}`
      );
    }
  }
  return lines.join("\n");
}

function formatCleanupSummary(res: StorageCleanupResult): string {
  const mode = res.dryRun ? " (dry-run)" : "";
  return [
    `Storage cleanup${mode}: freed ${formatBytes(res.freedBytes)}`,
    `  Generations deleted: ${res.deletedGenerations} (discarded ${res.breakdown.discarded.count}, historical ${res.breakdown.historical.count})`,
    `  DB assets deleted:   ${res.deletedAssets}`,
    `  Storage orphans:     ${res.deletedStorageFiles}`,
  ].join("\n");
}

const VALID_ACTIONS = new Set<StorageCleanupAction>([
  "discarded",
  "historical",
  "orphans",
]);

export function registerStorageCommands(
  program: Command,
  getCtx: () => { rt: CliRuntime; api: ApiClient }
): void {
  const cmd = program
    .command("storage")
    .description(
      "Inspect storage usage, clean up redundant media, and sync local <-> cloud (Turso/S3)"
    );

  cmd
    .command("status")
    .description("Show active database and asset storage drivers")
    .action(async () => {
      const { rt, api } = getCtx();
      const data = await api.get<StorageStatus>("/api/storage/status");
      emitResult(rt, data, () => {
        const bucket = data.s3Bucket ? ` (bucket: ${data.s3Bucket})` : "";
        return `DB: ${data.dbDriver} | Assets: ${data.assetDriver}${bucket} | Machine: ${data.machineId}`;
      });
    });

  cmd
    .command("stats")
    .description(
      "Show storage usage breakdown across projects, episodes, global characters, and orphans"
    )
    .option(
      "--time <preset>",
      "Time filter: all | 7d | 30d | older_30d | older_90d",
      "all"
    )
    .option(
      "--archive <mode>",
      "Archive filter: all | active | archived",
      "all"
    )
    .option(
      "--category <category>",
      "Category filter: all | project_episodes | project_assets | characters | orphans",
      "all"
    )
    .option(
      "--version-status <status>",
      "Video version filter: all | current | historical | discarded",
      "all"
    )
    .option(
      "--scan-orphans",
      "Scan active storage backend (e.g. S3) for unindexed stray files",
      false
    )
    .action(
      async (opts: {
        time: string;
        archive: string;
        category: string;
        versionStatus: string;
        scanOrphans: boolean;
      }) => {
        const { rt, api } = getCtx();
        const qs = new URLSearchParams({
          time: opts.time,
          archive: opts.archive,
          category: opts.category,
          versionStatus: opts.versionStatus,
        });
        if (opts.scanOrphans) {
          qs.set("scanStorageOrphans", "true");
        }
        const data = await api.get<StorageStatsResponse>(
          `/api/storage/stats?${qs.toString()}`
        );
        emitResult(rt, data, () => formatStatsSummary(data));
      }
    );

  cmd
    .command("cleanup")
    .description(
      "Clean up discarded video versions, historical non-active versions, or unreferenced orphan files"
    )
    .option(
      "--actions <list>",
      "Comma-separated actions: discarded,historical,orphans",
      "discarded,orphans"
    )
    .option("--project <projectId>", "Restrict cleanup to a specific project")
    .option("--episode <episodeId>", "Restrict cleanup to a specific episode")
    .option(
      "--no-storage-orphans",
      "Skip deleting unindexed files on disk/S3 when cleaning orphans"
    )
    .option("--dry-run", "Preview affected files and freed bytes without deleting", false)
    .action(
      async (opts: {
        actions: string;
        project?: string;
        episode?: string;
        storageOrphans: boolean;
        dryRun: boolean;
      }) => {
        const { rt, api } = getCtx();
        const parsedActions = opts.actions
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean) as StorageCleanupAction[];

        if (
          parsedActions.length === 0 ||
          parsedActions.some((a) => !VALID_ACTIONS.has(a))
        ) {
          throw new CliError(
            `Invalid --actions "${opts.actions}". Allowed: discarded, historical, orphans.`,
            2
          );
        }

        const payload = {
          actions: parsedActions,
          ...(opts.project ? { projectId: opts.project } : {}),
          ...(opts.episode ? { episodeId: opts.episode } : {}),
          includeStorageOrphans: opts.storageOrphans,
        };

        const preview = await api.post<StorageCleanupResult>(
          "/api/storage/cleanup",
          { ...payload, dryRun: true }
        );

        if (opts.dryRun || rt.dryRun) {
          emitResult(rt, preview, () => formatCleanupSummary(preview));
          return;
        }

        const scopeTarget = opts.episode
          ? `episode ${opts.episode}`
          : opts.project
            ? `project ${opts.project}`
            : "all storage";

        await requireConfirmation(rt, {
          action: `storage cleanup (${parsedActions.join(",")})`,
          target: scopeTarget,
          summary: `Delete ${preview.deletedGenerations} generation(s), ${preview.deletedAssets} DB asset(s), ${preview.deletedStorageFiles} storage orphan(s); free ${formatBytes(preview.freedBytes)}`,
        });

        const result = await api.post<StorageCleanupResult>(
          "/api/storage/cleanup",
          { ...payload, dryRun: false }
        );
        emitResult(rt, result, () => formatCleanupSummary(result));
      }
    );

  for (const direction of ["push", "pull"] as const) {
    cmd
      .command(direction)
      .description(
        direction === "push"
          ? "Idempotently push local SQLite/assets to configured Turso/S3"
          : "Idempotently pull cloud Turso/S3 data into local SQLite/assets"
      )
      .option("--scope <scope>", "What to sync: auto | all | db | assets", "auto")
      .option("--dry-run", "Preview counts without writing data", false)
      .action(async (opts: { scope: string; dryRun: boolean }) => {
        const { rt, api } = getCtx();
        const data = await api.post<StorageSyncResult>("/api/storage/sync", {
          direction,
          scope: opts.scope,
          dryRun: Boolean(opts.dryRun || rt.dryRun),
        });
        emitResult(rt, data, () => formatSyncSummary(data));
      });
  }
}

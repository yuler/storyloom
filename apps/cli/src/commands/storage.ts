import type { Command } from "commander";
import type { ApiClient, CliRuntime } from "../client";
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

export function registerStorageCommands(
  program: Command,
  getCtx: () => { rt: CliRuntime; api: ApiClient }
): void {
  const cmd = program
    .command("storage")
    .description("Inspect storage backends and sync local <-> cloud (Turso/S3)");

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

import { loadEnvFiles } from "../config";
import {
  runStorageSync,
  type SyncDirection,
  type SyncScope,
} from "../lib/storageSync";
import { getStorageStatusSnapshot } from "../routes/storage";

loadEnvFiles();

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(value >= 100 ? 0 : value >= 10 ? 1 : 2)} ${units[idx]}`;
}

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "0s";
  const s = Math.round(sec);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return rem > 0 ? `${m}m${rem}s` : `${m}m`;
}

const args = process.argv.slice(2);
const action = args[0];

if (action === "status") {
  console.log(JSON.stringify(getStorageStatusSnapshot(), null, 2));
  process.exit(0);
}

if (action !== "push" && action !== "pull") {
  console.error(
    "Usage: bun src/scripts/storageSync.ts <status|push|pull> [--dry-run] [--scope auto|all|db|assets]"
  );
  process.exit(1);
}

const direction: SyncDirection = action;
const verb = direction === "push" ? "upload" : "download";
const dryRun = args.includes("--dry-run");
const scopeIdx = args.indexOf("--scope");
const rawScope = scopeIdx >= 0 ? args[scopeIdx + 1] : "auto";
if (
  rawScope !== "auto" &&
  rawScope !== "all" &&
  rawScope !== "db" &&
  rawScope !== "assets"
) {
  console.error(
    `Invalid --scope "${rawScope}": expected auto, all, db, or assets.`
  );
  process.exit(1);
}
const scope = rawScope as SyncScope;

let lastLogged = 0;
const result = await runStorageSync({
  direction,
  scope,
  dryRun,
  onAssetProgress: (p) => {
    if (p.phase === "plan") {
      const modeTag = dryRun ? " (dry-run)" : "";
      process.stderr.write(
        `[storage:${direction}${modeTag}] ${p.pendingCount} to ${verb} (${formatBytes(p.pendingBytes)}), ${p.skippedCount} already synced (total ${p.total})\n`
      );
      return;
    }

    const now = Date.now();
    if (p.done === p.total || now - lastLogged >= 500) {
      lastLogged = now;
      const speed = `${formatBytes(p.bytesPerSec)}/s`;
      const remainingBytes = Math.max(0, p.pendingBytes - p.transferredBytes);
      const eta =
        !dryRun && p.bytesPerSec > 0 && remainingBytes > 0
          ? ` · ETA ${formatDuration(remainingBytes / p.bytesPerSec)}`
          : "";
      const speedSegment = dryRun ? "" : ` · ${speed}${eta}`;
      process.stderr.write(
        `\r\x1b[2K[storage:${direction}] ${p.done}/${p.total} (${formatBytes(p.transferredBytes)} / ${formatBytes(p.pendingBytes)})${speedSegment}`
      );
      if (p.done === p.total) process.stderr.write("\n");
    }
  },
});
console.log(JSON.stringify(result, null, 2));

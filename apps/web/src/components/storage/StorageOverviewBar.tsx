import type {
  StorageArchiveFilter,
  StorageCategoryFilter,
  StorageCleanupAction,
  StorageStatsResponse,
  StorageTimePreset,
  StorageVersionStatusFilter,
} from "@storyloom/shared";
import { ChevronRight, HardDrive, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatBytes } from "./storageFormat";

const TIME_OPTIONS: Array<{ value: StorageTimePreset; label: string }> = [
  { value: "all", label: "全部" },
  { value: "7d", label: "近 7 天" },
  { value: "30d", label: "近 30 天" },
  { value: "older_30d", label: "30 天前" },
  { value: "older_90d", label: "90 天前" },
];

const ARCHIVE_OPTIONS: Array<{ value: StorageArchiveFilter; label: string }> = [
  { value: "all", label: "含已归档" },
  { value: "active", label: "仅活跃" },
  { value: "archived", label: "仅已归档" },
];

const CATEGORY_OPTIONS: Array<{ value: StorageCategoryFilter; label: string }> =
  [
    { value: "all", label: "全部分类" },
    { value: "project_episodes", label: "项目分集" },
    { value: "project_assets", label: "项目素材" },
    { value: "characters", label: "全局角色" },
    { value: "orphans", label: "孤立资源" },
  ];

const VERSION_OPTIONS: Array<{
  value: StorageVersionStatusFilter;
  label: string;
}> = [
  { value: "all", label: "全部版本" },
  { value: "current", label: "当前采用" },
  { value: "historical", label: "历史版本" },
  { value: "discarded", label: "已废弃" },
];

export function StorageFilterBar({
  time,
  archive,
  category,
  versionStatus,
  onTimeChange,
  onArchiveChange,
  onCategoryChange,
  onVersionStatusChange,
}: {
  time: StorageTimePreset;
  archive: StorageArchiveFilter;
  category: StorageCategoryFilter;
  versionStatus: StorageVersionStatusFilter;
  onTimeChange: (v: StorageTimePreset) => void;
  onArchiveChange: (v: StorageArchiveFilter) => void;
  onCategoryChange: (v: StorageCategoryFilter) => void;
  onVersionStatusChange: (v: StorageVersionStatusFilter) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <FilterGroup options={TIME_OPTIONS} value={time} onChange={onTimeChange} />
      <FilterGroup
        options={ARCHIVE_OPTIONS}
        value={archive}
        onChange={onArchiveChange}
      />
      <FilterGroup
        options={CATEGORY_OPTIONS}
        value={category}
        onChange={onCategoryChange}
      />
      <FilterGroup
        options={VERSION_OPTIONS}
        value={versionStatus}
        onChange={onVersionStatusChange}
      />
    </div>
  );
}

export function StorageKpiGrid({
  data,
}: {
  data: StorageStatsResponse | undefined;
}) {
  const summary = data?.summary;
  const aux = data?.aux;

  return (
    <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      <KpiCard
        label="总占用空间"
        value={summary ? formatBytes(summary.totalBytes) : "—"}
        sub={
          summary
            ? `共 ${summary.fileCount.toLocaleString()} 个文件`
            : "加载中..."
        }
      />
      <KpiCard
        label="可释放空间"
        value={summary ? formatBytes(summary.reclaimableBytes) : "—"}
        sub={
          summary
            ? `历史 ${formatBytes(summary.historicalVideoBytes)} · 废弃 ${formatBytes(summary.discardedVideoBytes)} · 孤立 ${formatBytes(summary.orphanBytes)}`
            : "计算中..."
        }
        highlight
      />
      <KpiCard
        label="项目与分集"
        value={summary ? formatBytes(summary.projectBytes) : "—"}
        sub={
          data
            ? `${data.projects.length} 个项目 · 素材 ${formatBytes(summary?.projectAssetBytes)}`
            : "—"
        }
      />
      <KpiCard
        label="全局角色库"
        value={summary ? formatBytes(summary.characterBytes) : "—"}
        sub={
          data
            ? `${data.characters.length} 个角色（${data.characters.filter((c) => c.unused).length} 个未使用）`
            : "—"
        }
      />
      <KpiCard
        label="数据库与缓存"
        value={
          aux
            ? aux.dbDriver === "local"
              ? formatBytes(aux.dbBytes)
              : "Turso"
            : "—"
        }
        sub={
          aux?.assetDriver === "s3"
            ? `本地 LRU 缓存 ${formatBytes(aux.localCacheBytes)}`
            : "本地 SQLite 文件大小"
        }
      />
    </section>
  );
}

function FilterGroup<T extends string>({
  options,
  value,
  onChange,
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <div className="inline-flex rounded-lg border bg-card p-0.5">
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          onClick={() => onChange(opt.value)}
          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
            value === opt.value
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
  highlight = false,
}: {
  label: string;
  value: string;
  sub: string;
  highlight?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border p-3.5 ${
        highlight ? "border-amber-500/40 bg-amber-500/5" : "bg-card"
      }`}
    >
      <div className="text-[11px] font-medium text-muted-foreground">
        {label}
      </div>
      <div className="mt-1 text-lg font-semibold tracking-tight tabular-nums">
        {value}
      </div>
      <div
        className="mt-0.5 truncate text-[11px] text-muted-foreground"
        title={sub}
      >
        {sub}
      </div>
    </div>
  );
}

export function StorageScopeBar({
  hasProjectRoute,
  projectName,
  episodeName,
  cleaningAction,
  scopeDiscardedBytes,
  scopeHistoricalBytes,
  scopeOrphanBytes,
  showOrphanCleanup,
  onGoRoot,
  onGoProject,
  onCleanup,
}: {
  hasProjectRoute: boolean;
  projectName: string | null;
  episodeName: string | null;
  cleaningAction: StorageCleanupAction | null;
  scopeDiscardedBytes: number;
  scopeHistoricalBytes: number;
  scopeOrphanBytes: number;
  showOrphanCleanup: boolean;
  onGoRoot: () => void;
  onGoProject: () => void;
  onCleanup: (action: StorageCleanupAction) => void;
}) {
  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3">
      <nav className="flex flex-wrap items-center gap-1 text-xs">
        <button
          type="button"
          onClick={onGoRoot}
          className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium transition-colors ${
            !hasProjectRoute
              ? "text-foreground"
              : "text-muted-foreground hover:bg-muted hover:text-foreground"
          }`}
        >
          <HardDrive className="size-3.5" />
          全部存储
        </button>
        {projectName && (
          <>
            <ChevronRight className="size-3.5 text-muted-foreground" />
            <button
              type="button"
              onClick={onGoProject}
              className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                !episodeName
                  ? "text-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              {projectName}
            </button>
          </>
        )}
        {episodeName && (
          <>
            <ChevronRight className="size-3.5 text-muted-foreground" />
            <span className="px-1.5 py-0.5 font-medium text-foreground">
              {episodeName}
            </span>
          </>
        )}
      </nav>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={cleaningAction !== null || scopeDiscardedBytes <= 0}
          onClick={() => onCleanup("discarded")}
          className="gap-1.5 text-xs text-rose-600 hover:text-rose-700 dark:text-rose-400"
        >
          <Trash2 className="size-3.5" />
          清理已废弃
          {scopeDiscardedBytes > 0 && (
            <span className="tabular-nums">
              ({formatBytes(scopeDiscardedBytes)})
            </span>
          )}
        </Button>

        <Button
          variant="outline"
          size="sm"
          disabled={cleaningAction !== null || scopeHistoricalBytes <= 0}
          onClick={() => onCleanup("historical")}
          className="gap-1.5 text-xs text-amber-600 hover:text-amber-700 dark:text-amber-400"
        >
          <Sparkles className="size-3.5" />
          精简历史版本
          {scopeHistoricalBytes > 0 && (
            <span className="tabular-nums">
              ({formatBytes(scopeHistoricalBytes)})
            </span>
          )}
        </Button>

        {showOrphanCleanup && (
          <Button
            variant="outline"
            size="sm"
            disabled={cleaningAction !== null || scopeOrphanBytes <= 0}
            onClick={() => onCleanup("orphans")}
            className="gap-1.5 text-xs"
          >
            <Trash2 className="size-3.5" />
            清理孤立资源
            {scopeOrphanBytes > 0 && (
              <span className="tabular-nums">
                ({formatBytes(scopeOrphanBytes)})
              </span>
            )}
          </Button>
        )}
      </div>
    </section>
  );
}

import {
  PROJECT_ASSET_KIND_LABELS,
  type ProjectAssetKind,
} from "@storyloom/shared";
import { Search, X } from "lucide-react";
import {
  PROJECT_ASSET_KIND_OPTIONS,
  type AssetImageStatusFilter,
} from "@/components/assets/useProjectAssetsController";
import { Input } from "@/components/ui/input";

interface ProjectAssetsFilterBarProps {
  filterKind: "all" | ProjectAssetKind;
  onFilterKindChange: (kind: "all" | ProjectAssetKind) => void;
  kindCounts: Record<"all" | ProjectAssetKind, number>;
  filterImageStatus: AssetImageStatusFilter;
  onFilterImageStatusChange: (status: AssetImageStatusFilter) => void;
  missingCount: number;
  readyCount: number;
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
}

export function ProjectAssetsFilterBar({
  filterKind,
  onFilterKindChange,
  kindCounts,
  filterImageStatus,
  onFilterImageStatusChange,
  missingCount,
  readyCount,
  searchQuery,
  onSearchQueryChange,
}: ProjectAssetsFilterBarProps) {
  const kindOptions: Array<{
    value: "all" | ProjectAssetKind;
    label: string;
    count: number;
  }> = [
    { value: "all", label: "全部", count: kindCounts.all },
    ...PROJECT_ASSET_KIND_OPTIONS.map((k) => ({
      value: k,
      label: PROJECT_ASSET_KIND_LABELS[k],
      count: kindCounts[k],
    })),
  ];

  const statusOptions: Array<{
    value: AssetImageStatusFilter;
    label: string;
    count?: number;
  }> = [
    { value: "all", label: "全部状态" },
    { value: "missing", label: "待补图", count: missingCount },
    { value: "ready", label: "已配图", count: readyCount },
  ];

  return (
    <div className="flex flex-wrap items-center justify-between gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border bg-card p-0.5">
          {kindOptions.map((opt) => {
            const active = filterKind === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => onFilterKindChange(opt.value)}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <span>{opt.label}</span>
                <span
                  className={`text-[10px] tabular-nums ${
                    active ? "opacity-85" : "text-muted-foreground/75"
                  }`}
                >
                  {opt.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="inline-flex rounded-lg border bg-card p-0.5">
          {statusOptions.map((opt) => {
            const active = filterImageStatus === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => onFilterImageStatusChange(opt.value)}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? "bg-accent text-accent-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <span>{opt.label}</span>
                {opt.count !== undefined && (
                  <span
                    className={`text-[10px] tabular-nums ${
                      opt.value === "missing" && opt.count > 0 && !active
                        ? "text-amber-600 dark:text-amber-400"
                        : "opacity-75"
                    }`}
                  >
                    {opt.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="relative w-full sm:w-64">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={searchQuery}
          onChange={(e) => onSearchQueryChange(e.target.value)}
          placeholder="搜索素材名称、描述或 Prompt..."
          className="h-8 bg-card pl-8 pr-7 text-xs"
        />
        {searchQuery && (
          <button
            type="button"
            aria-label="清空搜索"
            onClick={() => onSearchQueryChange("")}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

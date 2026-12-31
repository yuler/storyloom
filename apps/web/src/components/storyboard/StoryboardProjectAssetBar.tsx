import { useRef, useState } from "react";
import {
  PROJECT_ASSET_KIND_LABELS,
  type ProjectAssetKind,
  type StoryboardProjectAssetRef,
} from "@storyloom/shared";
import {
  ChevronDown,
  ChevronRight,
  ImagePlus,
  Layers,
  Loader2,
  ZoomIn,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useHorizontalWheel } from "@/hooks/useHorizontalWheel";
import type { StoryboardPreviewImage } from "./StoryboardCharacterBar";

interface StoryboardProjectAssetBarProps {
  resolvedRefs: StoryboardProjectAssetRef[];
  uploadingAssetId: string | null;
  /** Shared with the character bar so both collapse together. */
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onUploadAssetImage: (assetId: string, file: File) => void;
  onPreviewImage: (image: StoryboardPreviewImage) => void;
}

export function StoryboardProjectAssetBar({
  resolvedRefs,
  uploadingAssetId,
  collapsed,
  onToggleCollapsed,
  onUploadAssetImage,
  onPreviewImage,
}: StoryboardProjectAssetBarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadTargetIdRef = useRef<string | null>(null);
  const cardsScrollRef = useHorizontalWheel<HTMLDivElement>();
  const [kindFilter, setKindFilter] = useState<"all" | ProjectAssetKind>("all");

  const missingRefs = resolvedRefs.filter((r) => !r.image?.assetUrl);
  const readyCount = resolvedRefs.length - missingRefs.length;
  const countByKind: Record<ProjectAssetKind, number> = {
    scene: 0,
    prop: 0,
    element: 0,
  };
  for (const r of resolvedRefs) {
    countByKind[r.projectAsset.kind] += 1;
  }
  const visibleRefs =
    kindFilter === "all"
      ? resolvedRefs
      : resolvedRefs.filter((r) => r.projectAsset.kind === kindFilter);
  const KIND_TABS: Array<{ key: "all" | ProjectAssetKind; label: string; count: number }> = [
    { key: "all", label: "全部", count: resolvedRefs.length },
    { key: "scene", label: PROJECT_ASSET_KIND_LABELS.scene, count: countByKind.scene },
    { key: "prop", label: PROJECT_ASSET_KIND_LABELS.prop, count: countByKind.prop },
    { key: "element", label: PROJECT_ASSET_KIND_LABELS.element, count: countByKind.element },
  ];

  return (
    <div className="min-w-0 flex-1 basis-0 space-y-2 bg-muted/20 px-4 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-expanded={!collapsed}
            title={collapsed ? "展开人物与素材" : "收起人物与素材"}
            className="flex items-center gap-1 font-medium hover:text-foreground"
          >
            {collapsed ? (
              <ChevronRight className="size-3.5 text-muted-foreground" />
            ) : (
              <ChevronDown className="size-3.5 text-muted-foreground" />
            )}
            <Layers className="size-3.5 text-muted-foreground" />
            本集场景 / 道具 / 元素
          </button>
          <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
            已选 {resolvedRefs.length} · 有图 {readyCount}/{resolvedRefs.length}
          </Badge>
          {missingRefs.length > 0 && (
            <Badge
              variant="outline"
              className="h-5 border-amber-500/40 bg-amber-500/10 px-1.5 text-[10px] text-amber-700 dark:text-amber-300"
            >
              {missingRefs.length} 个待补图
            </Badge>
          )}
        </div>

        {/* Quick kind filter tabs: 全部 / 场景 / 道具 / 元素 */}
        {!collapsed && resolvedRefs.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {KIND_TABS.map((tab) => {
              const active = kindFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setKindFilter(tab.key)}
                  className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] transition ${
                    active
                      ? "border-primary bg-primary/10 font-medium text-primary"
                      : "border-border bg-background text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="tabular-nums opacity-70">{tab.count}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Selected asset visual thumbnails with sequential 图 N badges */}
      {!collapsed && resolvedRefs.length > 0 && (
        visibleRefs.length === 0 ? (
          <p className="py-2 text-[11px] text-muted-foreground">
            本集暂无「{PROJECT_ASSET_KIND_LABELS[kindFilter as ProjectAssetKind]}」类素材。
          </p>
        ) : (
        <div ref={cardsScrollRef} className="flex gap-2 overflow-x-auto pb-1">
          {visibleRefs.map((ref) => {
            const { projectAsset, image, imageIndex } = ref;
            const kindLabel = PROJECT_ASSET_KIND_LABELS[projectAsset.kind];
            const isUploading = uploadingAssetId === projectAsset.id;

            return (
              <div
                key={projectAsset.id}
                className="flex shrink-0 items-center gap-2.5 rounded-lg border bg-background p-1.5 pr-2.5 text-xs"
              >
                {image?.assetUrl ? (
                  <button
                    type="button"
                    onClick={() =>
                      onPreviewImage({
                        key: `asset:${projectAsset.id}`,
                        url: image.assetUrl!,
                        title: `${kindLabel} · ${projectAsset.name}`,
                        subtitle:
                          imageIndex !== null
                            ? `图 ${imageIndex} · ${image.label}`
                            : image.label,
                      })
                    }
                    className="group relative flex h-20 min-w-12 shrink-0 items-center justify-center overflow-hidden rounded border bg-muted transition hover:border-primary/60"
                  >
                    <img
                      src={image.assetUrl}
                      alt={projectAsset.name}
                      className="block h-full w-auto max-w-40 object-contain"
                    />
                    {imageIndex !== null && (
                      <span className="absolute left-1 top-1 rounded bg-black/75 px-1 py-0.5 text-[10px] font-semibold leading-tight text-white">
                        图{imageIndex}
                      </span>
                    )}
                    <span className="absolute inset-0 flex items-center justify-center bg-black/35 text-white opacity-0 transition group-hover:opacity-100">
                      <ZoomIn className="size-4" />
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => {
                      uploadTargetIdRef.current = projectAsset.id;
                      fileInputRef.current?.click();
                    }}
                    className="flex h-20 w-28 shrink-0 flex-col items-center justify-center gap-0.5 rounded border border-dashed border-amber-500/50 bg-amber-500/5 text-[10px] text-amber-700 transition hover:bg-amber-500/10 dark:text-amber-300"
                  >
                    {isUploading ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <ImagePlus className="size-3.5" />
                    )}
                    <span>上传设定图</span>
                  </button>
                )}

                <div className="min-w-0 max-w-[140px]">
                  <div className="truncate text-xs font-medium">
                    {projectAsset.name}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1 text-[10px] text-muted-foreground">
                    <span>{kindLabel}</span>
                    {imageIndex !== null ? (
                      <span>· 图 {imageIndex}</span>
                    ) : (
                      <span className="text-amber-600">· 待补图</span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        )
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          const targetId = uploadTargetIdRef.current;
          if (file && targetId) {
            onUploadAssetImage(targetId, file);
          }
          e.target.value = "";
        }}
      />
    </div>
  );
}

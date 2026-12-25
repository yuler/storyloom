import { useState } from "react";
import {
  pickProjectAssetImage,
  PROJECT_ASSET_KIND_LABELS,
  type ProjectAsset,
} from "@storyloom/shared";
import { Check, Copy, ExternalLink, Layers } from "lucide-react";
import { AspectRatioBadge } from "@/components/shared/AspectRatioBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import {
  getCachedMediaDimensions,
  setCachedMediaDimensions,
  type MediaDimensions,
} from "@/lib/mediaDimensions";

interface ProjectAssetInspectorProps {
  asset: ProjectAsset;
  activeImageId?: string | null;
  onOpenProjectAssets?: () => void;
}

export function ProjectAssetInspector({
  asset,
  activeImageId,
  onOpenProjectAssets,
}: ProjectAssetInspectorProps) {
  const kindLabel = PROJECT_ASSET_KIND_LABELS[asset.kind] ?? "素材";
  const picked = pickProjectAssetImage(asset, activeImageId);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [mediaDims, setMediaDims] = useState<
    { url: string; dims: MediaDimensions } | undefined
  >(() => {
    const cached = getCachedMediaDimensions(picked?.assetUrl);
    return picked?.assetUrl && cached
      ? { url: picked.assetUrl, dims: cached }
      : undefined;
  });

  const actualDims =
    picked?.assetUrl && mediaDims?.url === picked.assetUrl
      ? mediaDims.dims
      : getCachedMediaDimensions(picked?.assetUrl);

  const handleCopyPrompt = async () => {
    if (!asset.imagePrompt.trim()) return;
    await navigator.clipboard.writeText(asset.imagePrompt);
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 1600);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-1.5">
            <Badge
              variant="secondary"
              className="h-5 gap-1 bg-teal-500/10 px-1.5 text-[10px] text-teal-700 dark:text-teal-400"
            >
              <Layers className="size-3" />
              {kindLabel}
            </Badge>
            {picked?.label && (
              <Badge variant="outline" className="h-5 px-1.5 text-[10px]">
                {picked.label}
              </Badge>
            )}
          </div>
          <h3 className="truncate text-sm font-semibold">{asset.name}</h3>
          <p className="font-mono text-[10px] text-muted-foreground">
            {asset.id}
          </p>
        </div>
      </div>

      {onOpenProjectAssets && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 w-full gap-1.5 text-xs"
          onClick={onOpenProjectAssets}
        >
          <ExternalLink className="size-3.5" />
          前往项目素材库编辑
        </Button>
      )}

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-muted-foreground">
            当前参考图
          </span>
          {actualDims && (
            <AspectRatioBadge actual={actualDims} showDimensions />
          )}
        </div>
        <div
          className={`flex w-full items-center justify-center overflow-hidden rounded-lg border bg-muted ${
            picked?.assetUrl ? "" : "aspect-video"
          }`}
        >
          {picked?.assetUrl ? (
            <img
              src={picked.assetUrl}
              alt={asset.name}
              onLoad={(e) => {
                const dims = setCachedMediaDimensions(
                  picked.assetUrl,
                  e.currentTarget.naturalWidth,
                  e.currentTarget.naturalHeight
                );
                if (dims && picked.assetUrl) {
                  setMediaDims({ url: picked.assetUrl, dims });
                }
              }}
              className="block h-auto max-h-60 w-full object-contain"
            />
          ) : (
            <span className="text-xs text-muted-foreground">暂无参考图</span>
          )}
        </div>
        {asset.images.length > 1 && (
          <p className="text-[11px] text-muted-foreground">
            共 {asset.images.length} 张设定图版本，可在项目素材库切换默认主图。
          </p>
        )}
      </div>

      <Separator />

      <div className="space-y-3 text-xs">
        {asset.description && (
          <div className="space-y-1">
            <div className="text-[11px] font-medium text-muted-foreground">
              视觉设定描述
            </div>
            <p className="whitespace-pre-wrap leading-relaxed">
              {asset.description}
            </p>
          </div>
        )}

        {asset.imagePrompt && (
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-muted-foreground">
                Gemini 设定图 Prompt
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 gap-1 px-1.5 text-[10px]"
                onClick={() => void handleCopyPrompt()}
              >
                {copiedPrompt ? (
                  <Check className="size-3 text-emerald-600" />
                ) : (
                  <Copy className="size-3" />
                )}
                {copiedPrompt ? "已复制" : "复制"}
              </Button>
            </div>
            <p className="whitespace-pre-wrap rounded-md border bg-muted/40 p-2 leading-relaxed text-muted-foreground">
              {asset.imagePrompt}
            </p>
          </div>
        )}

        {!asset.description && !asset.imagePrompt && (
          <p className="text-muted-foreground">
            暂无视觉设定描述与 Prompt，可前往项目素材库补充。
          </p>
        )}
      </div>
    </div>
  );
}

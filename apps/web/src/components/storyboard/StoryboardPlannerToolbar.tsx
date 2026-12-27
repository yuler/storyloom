import type { resolveEpisodeGeminiRefs } from "@storyloom/shared";
import {
  Check,
  Copy,
  FileText,
  Image as ImageIcon,
  Images,
  Loader2,
  Plus,
  Settings2,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";

interface StoryboardPlannerToolbarProps {
  shotsCount: number;
  i2vShotsCount: number;
  ref2vaCount: number;
  uploadedCount: number;
  totalKeyframeCount: number;
  allProjectAssetsCount: number;
  episodeGemini: ReturnType<typeof resolveEpisodeGeminiRefs>;
  copiedKey: string | null;
  busyCopyKey: string | null;
  batchUploading: boolean;
  extractingAssets: boolean;
  textModelConfigured: boolean;
  onCopyCharacterFiles: () => void;
  onCopyRefImageCaptions: () => void;
  onCopyMissingAssetsPrompt: () => void;
  onCopyAllPrompt: () => void;
  onOpenBackfill: () => void;
  onExtractProjectAssets: () => void;
  onOpenAssetsDialog: () => void;
  onAddShot: () => void;
}

export function StoryboardPlannerToolbar({
  shotsCount,
  i2vShotsCount,
  ref2vaCount,
  uploadedCount,
  totalKeyframeCount,
  allProjectAssetsCount,
  episodeGemini,
  copiedKey,
  busyCopyKey,
  batchUploading,
  extractingAssets,
  textModelConfigured,
  onCopyCharacterFiles,
  onCopyRefImageCaptions,
  onCopyMissingAssetsPrompt,
  onCopyAllPrompt,
  onOpenBackfill,
  onExtractProjectAssets,
  onOpenAssetsDialog,
  onAddShot,
}: StoryboardPlannerToolbarProps) {
  const charCount = episodeGemini.allSlots.length;
  const assetCount = episodeGemini.allProjectAssetSlots.length;
  const copyRefLabel =
    copiedKey === "__files__"
      ? "已复制参考图"
      : charCount > 0 && assetCount > 0
        ? `一键复制参考图（${charCount} 人物 + ${assetCount} 素材）`
        : charCount > 0
          ? `一键复制参考图（${charCount} 人物）`
          : assetCount > 0
            ? `一键复制参考图（${assetCount} 素材）`
            : "一键复制参考图（0）";

  const missingAssetCount = episodeGemini.projectAssetRefs.filter(
    (r) => !r.image?.assetUrl
  ).length;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-background/80 px-4 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        {shotsCount > 0 && (
          <div
            role="group"
            aria-label="复制参考图与图注"
            className="inline-flex items-center divide-x divide-primary/15 overflow-hidden rounded-lg"
          >
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={
                episodeGemini.allImageSlots.length === 0 || busyCopyKey !== null
              }
              className="h-8 gap-1.5 rounded-none text-xs"
              onClick={onCopyCharacterFiles}
            >
              {busyCopyKey === "__files__" ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : copiedKey === "__files__" ? (
                <Check className="size-3.5 text-emerald-600" />
              ) : (
                <ImageIcon className="size-3.5" />
              )}
              {copyRefLabel}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={episodeGemini.allImageSlots.length === 0}
              title="复制「图1：xxx 定妆照 / 图x：xxx（场景）」文字图注"
              className="h-8 gap-1 rounded-none px-2.5 text-xs"
              onClick={onCopyRefImageCaptions}
            >
              {copiedKey === "__captions__" ? (
                <Check className="size-3.5 text-emerald-600" />
              ) : (
                <FileText className="size-3.5" />
              )}
              <span>{copiedKey === "__captions__" ? "已复制" : "图注"}</span>
            </Button>
          </div>
        )}

        {episodeGemini.projectAssetRefs.length > 0 && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="h-8 gap-1.5 text-xs"
            onClick={onCopyMissingAssetsPrompt}
          >
            {copiedKey === "__assets_prompt__" ? (
              <Check className="size-3.5 text-emerald-600" />
            ) : (
              <Copy className="size-3.5" />
            )}
            {copiedKey === "__assets_prompt__"
              ? "已复制素材出图 Prompt"
              : missingAssetCount > 0
                ? `复制待补图素材 Prompt (${missingAssetCount})`
                : `复制本集素材 Prompt (${episodeGemini.projectAssetRefs.length})`}
          </Button>
        )}

        {shotsCount > 0 && (
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={i2vShotsCount === 0}
              className="h-8 gap-1.5 text-xs"
              onClick={onCopyAllPrompt}
            >
              {copiedKey === "__all__" ? (
                <>
                  <Check className="size-3.5 text-emerald-600" />
                  已复制完整分镜 Prompt
                </>
              ) : (
                <>
                  <Copy className="size-3.5" />
                  {i2vShotsCount === 0
                    ? "全为 ref2va（无需关键帧图）"
                    : totalKeyframeCount > i2vShotsCount
                      ? `一键复制 ${i2vShotsCount} 镜 ${totalKeyframeCount} 张关键帧 Prompt`
                      : ref2vaCount > 0
                        ? `一键复制 ${i2vShotsCount} 镜首帧 Prompt（跳过 ref2va）`
                        : "一键复制完整 Prompt（发给 Gemini 逐镜生图）"}
                </>
              )}
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={i2vShotsCount === 0}
              className="h-8 gap-1.5 text-xs"
              onClick={onOpenBackfill}
            >
              {batchUploading ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Images className="size-3.5" />
              )}
              {batchUploading
                ? "批量上传中..."
                : `批量回传关键帧（${uploadedCount}/${totalKeyframeCount}）`}
            </Button>
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={extractingAssets || !textModelConfigured}
          className="h-8 gap-1.5 text-xs"
          onClick={onExtractProjectAssets}
        >
          {extractingAssets ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Sparkles className="size-3.5" />
          )}
          {extractingAssets ? "提取中..." : "AI 提取/补充素材"}
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 gap-1.5 text-xs"
          onClick={onOpenAssetsDialog}
        >
          <Settings2 className="size-3.5" />
          管理项目素材库 ({allProjectAssetsCount})
        </Button>

        {shotsCount > 0 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 gap-1.5 text-xs"
            onClick={onAddShot}
          >
            <Plus className="size-3.5" />
            新建镜头
          </Button>
        )}
      </div>
    </div>
  );
}

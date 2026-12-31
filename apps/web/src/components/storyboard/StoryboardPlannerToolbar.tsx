import { useEffect, useRef, useState } from "react";
import type {
  GeminiStoryboardCopyStage,
  resolveEpisodeGeminiRefs,
} from "@storyloom/shared";
import {
  Check,
  ChevronDown,
  Copy,
  FileText,
  Image as ImageIcon,
  Images,
  LayoutGrid,
  List,
  Loader2,
  Plus,
  Settings2,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ShortcutKbd } from "@/components/ui/kbd";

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
  shotLayout: "grid" | "list";
  onShotLayoutChange: (layout: "grid" | "list") => void;
  onCopyCharacterFiles: () => void;
  onCopyRefImageCaptions: () => void;
  onCopyMissingAssetsPrompt: () => void;
  onCopyAllPrompt: (stage?: GeminiStoryboardCopyStage) => void;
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
  shotLayout,
  onShotLayoutChange,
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

  const [copyMenuOpen, setCopyMenuOpen] = useState(false);
  const copyMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!copyMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (
        copyMenuRef.current &&
        !copyMenuRef.current.contains(event.target as Node)
      ) {
        setCopyMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [copyMenuOpen]);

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
              <ShortcutKbd keys="C" />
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
            <div ref={copyMenuRef} className="relative inline-flex">
              <div
                role="group"
                aria-label="复制分镜出图 Prompt"
                className="inline-flex items-center divide-x divide-primary/15 overflow-hidden rounded-lg"
              >
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={i2vShotsCount === 0}
                  className="h-8 gap-1.5 rounded-none text-xs"
                  onClick={() => onCopyAllPrompt("all")}
                >
                  {copiedKey === "__all__" ||
                  copiedKey === "__first_only__" ||
                  copiedKey === "__followup_only__" ? (
                    <>
                      <Check className="size-3.5 text-emerald-600" />
                      {copiedKey === "__first_only__"
                        ? "已复制阶段 1 首帧"
                        : copiedKey === "__followup_only__"
                          ? "已复制阶段 2 中/尾帧"
                          : "已复制完整分镜 Prompt"}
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
                  {i2vShotsCount > 0 && <ShortcutKbd keys="P" />}
                </Button>
                {i2vShotsCount > 0 && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    title="两阶段锁首帧复制选项"
                    aria-label="展开两阶段复制选项"
                    aria-expanded={copyMenuOpen}
                    className="h-8 rounded-none px-2 text-xs"
                    onClick={() => setCopyMenuOpen((v) => !v)}
                  >
                    <ChevronDown className="size-3.5" />
                  </Button>
                )}
              </div>
              {copyMenuOpen && (
                <div className="absolute left-0 top-full z-40 mt-1 w-64 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md">
                  <button
                    type="button"
                    className="flex w-full flex-col items-start rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-accent"
                    onClick={() => {
                      setCopyMenuOpen(false);
                      onCopyAllPrompt("first_only");
                    }}
                  >
                    <span className="font-medium">阶段 1：仅复制全部首帧</span>
                    <span className="text-[11px] text-muted-foreground">
                      自动跳过接力长镜复用首帧
                    </span>
                  </button>
                  <button
                    type="button"
                    className="flex w-full flex-col items-start rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-accent"
                    onClick={() => {
                      setCopyMenuOpen(false);
                      onCopyAllPrompt("followup_only");
                    }}
                  >
                    <span className="font-medium">
                      阶段 2：复制中/尾帧（锁首帧）
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      锁同镜首帧机位与布局，不附带场景图
                    </span>
                  </button>
                  <button
                    type="button"
                    className="flex w-full flex-col items-start rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-accent"
                    onClick={() => {
                      setCopyMenuOpen(false);
                      onCopyAllPrompt("all");
                    }}
                  >
                    <span className="font-medium">复制全部关键帧</span>
                    <span className="text-[11px] text-muted-foreground">
                      按镜号顺序一次输出全部首/中/尾帧
                    </span>
                  </button>
                </div>
              )}
            </div>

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
              <ShortcutKbd keys="U" />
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
          <>
            <div
              role="group"
              aria-label="分镜布局切换"
              className="inline-flex h-8 items-center rounded-lg border bg-background p-0.5"
            >
              <button
                type="button"
                title="网格视图"
                aria-pressed={shotLayout === "grid"}
                onClick={() => onShotLayoutChange("grid")}
                className={`inline-flex h-full items-center gap-1 rounded-md px-2 text-xs transition ${
                  shotLayout === "grid"
                    ? "bg-secondary font-medium text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <LayoutGrid className="size-3.5" />
                <span className="hidden sm:inline">网格</span>
              </button>
              <button
                type="button"
                title="列表视图"
                aria-pressed={shotLayout === "list"}
                onClick={() => onShotLayoutChange("list")}
                className={`inline-flex h-full items-center gap-1 rounded-md px-2 text-xs transition ${
                  shotLayout === "list"
                    ? "bg-secondary font-medium text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <List className="size-3.5" />
                <span className="hidden sm:inline">列表</span>
              </button>
              <ShortcutKbd keys="V" className="px-1" />
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              onClick={onAddShot}
            >
              <Plus className="size-3.5" />
              新建镜头
              <ShortcutKbd keys="N" />
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

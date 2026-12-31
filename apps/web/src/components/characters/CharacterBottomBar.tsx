import { useState } from "react";
import {
  buildAllCharacterPromptsText,
  buildCharacterProfileText,
  resolveCharacterPortraitPrompts,
  resolveCharacterRealPhotoPrompts,
  type Character,
} from "@storyloom/shared";
import {
  Check,
  Copy,
  Files,
  FileText,
  ImagePlus,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { api, getApiErrorMessage } from "@/lib/api";

interface CharacterBottomBarProps {
  character: Character;
  onOpenBackfill: () => void;
}

export function CharacterBottomBar({
  character,
  onOpenBackfill,
}: CharacterBottomBarProps) {
  const [copyingPhotos, setCopyingPhotos] = useState(false);
  const [photosCopied, setPhotosCopied] = useState(false);
  const [infoCopied, setInfoCopied] = useState(false);
  const [promptsCopied, setPromptsCopied] = useState(false);

  const realAssetIds = character.images
    .filter((i) => i.kind === "real")
    .map((i) => i.assetId);
  const hasRealPhotos = realAssetIds.length > 0;
  const realPromptCount = hasRealPhotos
    ? 0
    : resolveCharacterRealPhotoPrompts(character).length;
  const portraitCount = resolveCharacterPortraitPrompts(character).length;
  const profileText = buildCharacterProfileText(character);

  const handleCopyPhotosAndInfo = async () => {
    if (realAssetIds.length > 0) {
      setCopyingPhotos(true);
      try {
        const res = await api.assets.copyFilesToClipboard(realAssetIds);
        if (!res.ok) {
          toast.add({
            type: "warning",
            title: "暂不支持一次复制多张图片",
            description:
              res.error ?? "当前系统不支持一次复制多张原图，请逐张复制照片",
          });
          return;
        }
        setPhotosCopied(true);
        setTimeout(() => setPhotosCopied(false), 1800);
        toast.add({
          type: "success",
          title: `已复制 ${res.count} 张真实照片到剪贴板`,
        });
      } catch (err) {
        toast.add({
          type: "error",
          title: "复制真实照片失败",
          description: getApiErrorMessage(err, "请重试或逐张复制照片"),
        });
      } finally {
        setCopyingPhotos(false);
      }
      return;
    }

    try {
      await navigator.clipboard.writeText(profileText);
      setPhotosCopied(true);
      setTimeout(() => setPhotosCopied(false), 1800);
    } catch {
      toast.add({ type: "error", title: "复制基本信息失败" });
    }
  };

  const handleCopyInfoOnly = async () => {
    try {
      await navigator.clipboard.writeText(profileText);
      setInfoCopied(true);
      setTimeout(() => setInfoCopied(false), 1800);
    } catch {
      toast.add({ type: "error", title: "复制基本信息失败" });
    }
  };

  const handleCopyAllPrompts = async () => {
    try {
      const text = buildAllCharacterPromptsText(character);
      await navigator.clipboard.writeText(text);
      setPromptsCopied(true);
      setTimeout(() => setPromptsCopied(false), 1800);
    } catch {
      toast.add({ type: "error", title: "复制所有 Prompt 失败" });
    }
  };

  return (
    <div className="shrink-0 border-t bg-card/95 px-5 py-2.5 backdrop-blur">
      <div className="mx-auto flex w-full max-w-[1440px] flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={copyingPhotos}
              onClick={() => void handleCopyPhotosAndInfo()}
              title={
                realAssetIds.length > 0
                  ? "复制全部真实照片到剪贴板（角色基本信息已自动附带在「复制所有 Prompt」中）"
                  : "当前暂无真实照片，点击复制角色基本信息"
              }
              className="h-8 gap-1.5 rounded-r-none border-r-0 px-3 text-xs"
            >
              {copyingPhotos ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : photosCopied ? (
                <Check className="size-3.5 text-emerald-600" />
              ) : (
                <Files className="size-3.5" />
              )}
              {photosCopied
                ? realAssetIds.length > 0
                  ? `已复制 ${realAssetIds.length} 张真实照`
                  : "已复制基本信息"
                : `1. 复制真实照${realAssetIds.length > 0 ? ` (${realAssetIds.length})` : ""}与信息`}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleCopyInfoOnly()}
              title="仅复制角色基本信息文本（名字、简介、设定）"
              className="h-8 gap-1 rounded-l-none px-2 text-[11px] text-muted-foreground hover:text-foreground"
            >
              {infoCopied ? (
                <Check className="size-3 text-emerald-600" />
              ) : (
                <FileText className="size-3" />
              )}
              {infoCopied ? "已复制" : "仅信息"}
            </Button>
          </div>

          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={() => void handleCopyAllPrompts()}
            title={
              hasRealPhotos
                ? "复制角色基本信息 + 1 头像 Prompt + 全部定妆照 Prompt"
                : `当前暂无真实照片：自动打包角色基本信息 + ${realPromptCount} 条真实照片 Prompt + 1 头像 Prompt + ${portraitCount} 条定妆照 Prompt`
            }
            className="h-8 gap-1.5 px-3 text-xs"
          >
            {promptsCopied ? (
              <Check className="size-3.5" />
            ) : (
              <Copy className="size-3.5" />
            )}
            {promptsCopied
              ? "已复制所有 Prompt"
              : hasRealPhotos
                ? `2. 一键复制所有 Prompt（头像1 · 定妆${portraitCount}）`
                : `2. 一键复制所有 Prompt（真实${realPromptCount} · 头像1 · 定妆${portraitCount}）`}
          </Button>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={onOpenBackfill}
            className="h-8 gap-1.5 px-3 text-xs"
          >
            <ImagePlus className="size-3.5" />
            3. 弹窗回填
          </Button>
        </div>
      </div>
    </div>
  );
}

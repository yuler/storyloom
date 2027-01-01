import { useState } from "react";
import {
  buildGeminiProjectAssetsBatchPrompt,
  buildGeminiStoryboardCopyAll,
  type Character,
  type EpisodeStoryboard,
  type GeminiStoryboardCopyStage,
  type Project,
  type ProjectAsset,
  type resolveEpisodeGeminiRefs,
  type StoryboardGeminiImageSlot,
} from "@storyloom/shared";
import { toast } from "@/components/ui/toast";
import { api, getApiErrorMessage } from "@/lib/api";
import { copySingleImageToClipboard } from "@/lib/characterSheet";

interface UseStoryboardClipboardParams {
  effectiveStoryboard: EpisodeStoryboard;
  i2vShotsCount: number;
  charactersById: ReadonlyMap<string, Character>;
  projectCast: Project["cast"];
  projectAssetsById: ReadonlyMap<string, ProjectAsset>;
  styleContext: string;
  projectDescription?: string;
  targetAspect: { width: number; height: number };
  episodeGemini: ReturnType<typeof resolveEpisodeGeminiRefs>;
  onClearError: () => void;
}

function collectUniqueRefSlots(slots: readonly StoryboardGeminiImageSlot[]) {
  const uniqueSlots: StoryboardGeminiImageSlot[] = [];
  const seenAssetIds = new Set<string>();
  for (const slot of slots) {
    if (!slot.image.assetUrl || seenAssetIds.has(slot.image.assetId)) {
      continue;
    }
    seenAssetIds.add(slot.image.assetId);
    uniqueSlots.push(slot);
  }
  const captionText = uniqueSlots
    .map((slot, idx) =>
      slot.role === "project_asset"
        ? `图${idx + 1}：${slot.projectAssetName}（${slot.roleLabel}）`
        : `图${idx + 1}：${slot.characterName} ${slot.roleLabel}`
    )
    .join("\n");
  return { uniqueSlots, captionText };
}

export function useStoryboardClipboard({
  effectiveStoryboard,
  i2vShotsCount,
  charactersById,
  projectCast,
  projectAssetsById,
  styleContext,
  projectDescription,
  targetAspect,
  episodeGemini,
  onClearError,
}: UseStoryboardClipboardParams) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [busyCopyKey, setBusyCopyKey] = useState<string | null>(null);

  const markCopied = (key: string) => {
    setCopiedKey(key);
    setTimeout(
      () => setCopiedKey((prev) => (prev === key ? null : prev)),
      1800
    );
  };

  const copyText = async (key: string, text: string) => {
    onClearError();
    try {
      await navigator.clipboard.writeText(text);
      markCopied(key);
    } catch {
      toast.add({
        type: "error",
        title: "复制失败",
        description: "请检查浏览器剪贴板权限",
      });
    }
  };

  const handleCopyAllPrompt = (stage: GeminiStoryboardCopyStage = "all") => {
    if (i2vShotsCount === 0) return;
    const text = buildGeminiStoryboardCopyAll(
      effectiveStoryboard,
      charactersById,
      styleContext,
      projectCast,
      projectAssetsById,
      targetAspect,
      { stage }
    );
    if (!text) {
      toast.add({
        type: "warning",
        title:
          stage === "followup_only"
            ? "本集暂无中/尾帧可复制"
            : "本集暂无独立首帧可复制",
      });
      return;
    }
    const key =
      stage === "first_only"
        ? "__first_only__"
        : stage === "followup_only"
          ? "__followup_only__"
          : "__all__";
    void copyText(key, text);
  };

  const handleCopyMissingAssetsPrompt = () => {
    const missing = episodeGemini.projectAssetRefs
      .filter((r) => !r.image?.assetUrl)
      .map((r) => r.projectAsset);
    const targets =
      missing.length > 0
        ? missing
        : episodeGemini.projectAssetRefs.map((r) => r.projectAsset);
    if (targets.length === 0) return;
    const text = buildGeminiProjectAssetsBatchPrompt(
      targets,
      styleContext,
      projectDescription,
      targetAspect
    );
    if (!text) return;
    void copyText("__assets_prompt__", text);
  };

  const handleCopyCharacterFiles = async (
    slots: readonly StoryboardGeminiImageSlot[] = episodeGemini.allImageSlots,
    key = "__files__"
  ) => {
    const { uniqueSlots, captionText } = collectUniqueRefSlots(slots);
    if (uniqueSlots.length === 0) {
      toast.add({
        type: "warning",
        title: "暂无可复制的参考图",
        description: "请先为角色或场景/道具上传设定图",
      });
      return;
    }
    onClearError();
    setBusyCopyKey(key);
    try {
      const res = await api.assets.copyFilesToClipboard(
        uniqueSlots.map((slot) => slot.image.assetId),
        captionText
      );
      if (!res.ok) {
        toast.add({
          type: "warning",
          title: "暂不支持一次复制多张图片",
          description: res.error ?? "请改用单张复制",
        });
        return;
      }
      markCopied(key);
      toast.add({
        type: "success",
        title: `已复制 ${res.count} 张原图到剪贴板`,
        description: captionText,
      });
    } catch (err) {
      toast.add({
        type: "error",
        title: "复制多张原图失败",
        description: getApiErrorMessage(err, "请改用单张复制"),
      });
    } finally {
      setBusyCopyKey(null);
    }
  };

  const handleCopyRefImageCaptions = async () => {
    const { uniqueSlots, captionText } = collectUniqueRefSlots(
      episodeGemini.allImageSlots
    );
    if (uniqueSlots.length === 0) {
      toast.add({
        type: "warning",
        title: "暂无可复制的图注",
        description: "请先为角色或场景/道具上传设定图",
      });
      return;
    }
    try {
      await navigator.clipboard.writeText(captionText);
      markCopied("__captions__");
      toast.add({
        type: "success",
        title: `已复制 ${uniqueSlots.length} 条图注到剪贴板`,
        description: captionText,
      });
    } catch (err) {
      toast.add({
        type: "error",
        title: "复制图注失败",
        description: getApiErrorMessage(err, "请检查浏览器剪贴板权限"),
      });
    }
  };

  const handleCopyPreviewImage = async (imageUrl: string) => {
    onClearError();
    const key = `__preview__:${imageUrl}`;
    setBusyCopyKey(key);
    try {
      await copySingleImageToClipboard(imageUrl);
      markCopied(key);
    } catch (err) {
      toast.add({
        type: "error",
        title: "复制图片失败",
        description: getApiErrorMessage(err, "请检查浏览器剪贴板权限"),
      });
    } finally {
      setBusyCopyKey(null);
    }
  };

  return {
    copiedKey,
    busyCopyKey,
    copyText,
    handleCopyAllPrompt,
    handleCopyMissingAssetsPrompt,
    handleCopyCharacterFiles,
    handleCopyRefImageCaptions,
    handleCopyPreviewImage,
  };
}

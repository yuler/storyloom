import { useState } from "react";
import {
  MAX_REAL_IMAGES,
  buildCharacterProfileText,
  type Character,
  type CharacterImage,
  type CharacterPromptItem,
} from "@storyloom/shared";
import { Check, Files, FileText, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { api, getApiErrorMessage } from "@/lib/api";
import { copySingleImageToClipboard } from "@/lib/characterSheet";
import { CharacterImageDropzone } from "./CharacterImageDropzone";
import { CharacterRealPhotoPromptPicker } from "./CharacterRealPhotoPromptPicker";

interface CharacterRealPhotosProps {
  character: Character;
  images: CharacterImage[];
  onSavePromptItems: (items: CharacterPromptItem[]) => Promise<void>;
  onUploadFiles: (files: File[]) => Promise<string[]>;
  onRemoveImagesSilent: (imageIds: string[]) => Promise<void>;
  onRenameImage: (imageId: string, label: string) => void;
  onDeleteImage: (imageId: string) => void;
  onPreviewImage: (image: CharacterImage) => void;
}

interface CopyRealPhotosButtonProps {
  assetIds: string[];
  label?: string;
  size?: "xs" | "sm";
  onError?: (message: string) => void;
}

export function CopyRealPhotosButton({
  assetIds,
  label,
  size = "xs",
  onError,
}: CopyRealPhotosButtonProps) {
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const uniqueIds = Array.from(new Set(assetIds));
  const disabled = busy || uniqueIds.length === 0;

  const handleClick = async () => {
    if (disabled) return;
    setBusy(true);
    try {
      const res = await api.assets.copyFilesToClipboard(uniqueIds);
      if (!res.ok) {
        toast.add({
          type: "warning",
          title: "暂不支持一次复制多张图片",
          description:
            res.error ?? "当前系统不支持一次复制多张原图，请逐张复制照片",
        });
        return;
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      toast.add({
        type: "success",
        title: `已复制 ${res.count} 张真实照片到剪贴板`,
      });
    } catch (err) {
      const message = getApiErrorMessage(err, "复制多张原图失败");
      toast.add({
        type: "error",
        title: "复制多张原图失败",
        description: message,
      });
      onError?.(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button
      type="button"
      variant="outline"
      size={size}
      disabled={disabled}
      onClick={() => void handleClick()}
      title={
        uniqueIds.length > 0
          ? "一次复制全部人物真实照片，在 Gemini 中 Ctrl+V 粘贴多张原图"
          : "请先在上方上传人物真实照片"
      }
      className={
        size === "sm"
          ? "h-7 gap-1.5 px-2.5 text-xs"
          : "h-6 gap-1 px-2 text-[11px]"
      }
    >
      {busy ? (
        <Loader2 className={size === "sm" ? "size-3.5 animate-spin" : "size-3 animate-spin"} />
      ) : copied ? (
        <Check className={size === "sm" ? "size-3.5 text-emerald-600" : "size-3 text-emerald-600"} />
      ) : (
        <Files className={size === "sm" ? "size-3.5" : "size-3"} />
      )}
      {copied
        ? "已复制真实照"
        : label ?? `复制真实照${uniqueIds.length > 0 ? ` (${uniqueIds.length})` : ""}`}
    </Button>
  );
}

/** 一键复制「角色名 + 简介 + 描述」文本，和真实照片一起贴到 Gemini。 */
function CopyProfileButton({
  text,
  onError,
}: {
  text: string;
  onError: (message: string) => void;
}) {
  const [copied, setCopied] = useState(false);

  const handleClick = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      onError("复制人物简介失败，请手动选中复制");
    }
  };

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={!text}
      onClick={() => void handleClick()}
      title={text ? "复制角色名、简介和描述" : "请先填写角色简介或描述"}
      className="h-7 gap-1.5 px-2.5 text-xs"
    >
      {copied ? (
        <Check className="size-3.5 text-emerald-600" />
      ) : (
        <FileText className="size-3.5" />
      )}
      {copied ? "已复制简介" : "复制人物简介"}
    </Button>
  );
}

/** 真实照片：支持上传已有真人照或用下方提示词在 Gemini 生成，支持一键复制原图与简介。 */
export function CharacterRealPhotos({
  character,
  images,
  onSavePromptItems,
  onUploadFiles,
  onRemoveImagesSilent,
  onRenameImage,
  onDeleteImage,
  onPreviewImage,
}: CharacterRealPhotosProps) {
  const profileText = buildCharacterProfileText(character);

  const showCopyError = (message: string) => {
    toast.add({ type: "error", title: "复制失败", description: message });
  };

  const copyOne = async (image: CharacterImage) => {
    if (!image.assetUrl) return;
    try {
      await copySingleImageToClipboard(image.assetUrl);
      toast.add({ type: "success", title: "已复制图片到剪贴板" });
    } catch (err) {
      showCopyError(getApiErrorMessage(err, "复制图片失败"));
    }
  };

  return (
    <section className="rounded-xl border bg-card p-5 transition-colors focus-within:border-primary/60 focus-within:ring-1 focus-within:ring-primary/40">
      <CharacterImageDropzone
        title="真实照片"
        description="上传角色的真实参考照片，或使用下方提示词在 Gemini 生成（最多 3 张），用于生成 Q 版头像与定妆照。"
        images={images}
        maxCount={MAX_REAL_IMAGES}
        headerActions={
          <>
            <CopyProfileButton text={profileText} onError={showCopyError} />
            {images.length > 0 && (
              <CopyRealPhotosButton
                assetIds={images.map((img) => img.assetId)}
                label="复制全部照片"
                size="sm"
              />
            )}
          </>
        }
        onCopyImage={copyOne}
        onUploadFiles={onUploadFiles}
        onRemoveImagesSilent={onRemoveImagesSilent}
        onRenameImage={onRenameImage}
        onDeleteImage={onDeleteImage}
        onPreviewImage={onPreviewImage}
      />

      <div className="mt-8">
        <CharacterRealPhotoPromptPicker
          character={character}
          onSave={onSavePromptItems}
        />
      </div>
    </section>
  );
}

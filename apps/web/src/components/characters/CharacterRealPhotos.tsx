import { useState } from "react";
import {
  MAX_REAL_IMAGES,
  type CharacterImage,
} from "@storyloom/shared";
import { Check, Files, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { copySingleImageToClipboard } from "@/lib/characterSheet";
import { CharacterImageDropzone } from "./CharacterImageDropzone";

interface CharacterRealPhotosProps {
  images: CharacterImage[];
  onUploadFiles: (files: File[]) => Promise<void>;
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
      await api.assets.copyFilesToClipboard(uniqueIds);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : "复制多张原图失败");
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

/** 真实照片：常驻在 tab 外，支持一次复制全部原图 / 单张复制，方便贴到 Gemini。 */
export function CharacterRealPhotos({
  images,
  onUploadFiles,
  onRenameImage,
  onDeleteImage,
  onPreviewImage,
}: CharacterRealPhotosProps) {
  const [error, setError] = useState<string | null>(null);

  const copyOne = async (image: CharacterImage) => {
    if (!image.assetUrl) return;
    setError(null);
    try {
      await copySingleImageToClipboard(image.assetUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "复制图片失败");
    }
  };

  return (
    <section className="space-y-2 rounded-xl border bg-card p-5">
      <CharacterImageDropzone
        title="真实照片"
        description="上传角色的真实参考照片（最多 3 张），用于带给 Gemini 生成 Q 版头像、定妆照与服装图。"
        images={images}
        maxCount={MAX_REAL_IMAGES}
        headerActions={
          images.length > 0 ? (
            <CopyRealPhotosButton
              assetIds={images.map((img) => img.assetId)}
              label="复制全部照片"
              size="sm"
              onError={setError}
            />
          ) : null
        }
        onCopyImage={copyOne}
        onUploadFiles={onUploadFiles}
        onRenameImage={onRenameImage}
        onDeleteImage={onDeleteImage}
        onPreviewImage={onPreviewImage}
      />
      {error && (
        <p className="rounded-md bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}

import { useEffect, useRef, useState } from "react";
import {
  CHARACTER_IMAGE_KIND_LABELS,
  type Character,
  type CharacterImage,
  type CharacterImageKind,
} from "@storyloom/shared";
import { Star, Trash2, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface ImageActionsProps {
  characterId: string;
  layout?: "compact" | "wide";
  onPreviewImage?: (image: CharacterImage) => void;
  onSetDefaultImage: (characterId: string, imageId: string) => void;
  onDeleteImage: (characterId: string, imageId: string) => void;
}

export interface CharacterImageGroupSectionProps {
  kind: CharacterImageKind;
  character: Character;
  maxCount?: number;
  enableWindowPaste?: boolean;
  layout?: "compact" | "wide";
  onPreviewImage?: (image: CharacterImage) => void;
  onUploadImage: (
    characterId: string,
    file: File,
    label: string,
    kind: CharacterImageKind
  ) => Promise<void>;
  onSetDefaultImage: (characterId: string, imageId: string) => void;
  onDeleteImage: (characterId: string, imageId: string) => void;
}

function extractImageFiles(clipboard: DataTransfer | null): File[] {
  if (!clipboard) return [];
  const files: File[] = [];
  for (const item of Array.from(clipboard.items)) {
    if (item.kind === "file" && item.type.startsWith("image/")) {
      const file = item.getAsFile();
      if (file) files.push(file);
    }
  }
  if (files.length === 0) {
    for (const file of Array.from(clipboard.files)) {
      if (file.type.startsWith("image/")) files.push(file);
    }
  }
  return files;
}

function ImageCardGrid({
  images,
  characterId,
  layout = "compact",
  onPreviewImage,
  onSetDefaultImage,
  onDeleteImage,
}: ImageActionsProps & { images: CharacterImage[] }) {
  if (images.length === 0) {
    return layout === "wide" ? null : (
      <p className="text-[11px] text-muted-foreground/70">暂无</p>
    );
  }

  const gridClass =
    layout === "wide"
      ? "grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4"
      : "grid grid-cols-2 gap-2";

  return (
    <div className={gridClass}>
      {images.map((img) => (
        <div
          key={img.id}
          className={`group overflow-hidden border bg-background transition-colors ${
            layout === "wide"
              ? "rounded-xl hover:border-primary/60"
              : "rounded-lg"
          }`}
        >
          {onPreviewImage ? (
            <button
              type="button"
              onClick={() => onPreviewImage(img)}
              className="block aspect-square w-full overflow-hidden bg-muted text-left"
            >
              {img.assetUrl && (
                <img
                  src={img.assetUrl}
                  alt={img.label}
                  className="size-full object-cover transition-transform duration-200 group-hover:scale-105"
                />
              )}
            </button>
          ) : (
            <div className="aspect-square w-full bg-muted">
              {img.assetUrl && (
                <img
                  src={img.assetUrl}
                  alt={img.label}
                  className="size-full object-cover"
                />
              )}
            </div>
          )}
          <div
            className={`flex items-center justify-between gap-1 ${
              layout === "wide" ? "px-3 py-2" : "p-1.5"
            }`}
          >
            <div className="flex min-w-0 items-center gap-1.5">
              <span
                className={`truncate font-medium ${
                  layout === "wide" ? "text-xs" : "text-[11px]"
                }`}
              >
                {img.label}
              </span>
              {img.isDefault && (
                <Badge
                  variant="secondary"
                  className={
                    layout === "wide"
                      ? "h-4 shrink-0 px-1.5 text-[10px]"
                      : "h-4 px-1 text-[9px]"
                  }
                >
                  默认
                </Badge>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              {!img.isDefault && (
                <button
                  type="button"
                  onClick={() => onSetDefaultImage(characterId, img.id)}
                  className="rounded p-1 text-muted-foreground hover:text-amber-500"
                  title="设为默认"
                >
                  <Star className={layout === "wide" ? "size-3.5" : "size-3"} />
                </button>
              )}
              <button
                type="button"
                onClick={() => onDeleteImage(characterId, img.id)}
                className="rounded p-1 text-muted-foreground hover:text-destructive"
                title="删除图片"
              >
                <Trash2 className={layout === "wide" ? "size-3.5" : "size-3"} />
              </button>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function CharacterImageGroupSection({
  kind,
  character,
  maxCount,
  enableWindowPaste = false,
  layout = "compact",
  onPreviewImage,
  onUploadImage,
  onSetDefaultImage,
  onDeleteImage,
}: CharacterImageGroupSectionProps) {
  const [label, setLabel] = useState("");
  const [uploading, setUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const kindLabel = CHARACTER_IMAGE_KIND_LABELS[kind];
  const images = character.images.filter((img) => img.kind === kind);
  const remaining = maxCount != null ? maxCount - images.length : Infinity;
  const isFull = remaining <= 0;

  const uploadFiles = async (fileList: FileList | File[] | null | undefined) => {
    if (!fileList || fileList.length === 0 || isFull || uploading) return;
    const files = Array.from(fileList).filter((f) =>
      f.type.startsWith("image/")
    );
    if (files.length === 0) {
      setError("请拖入或粘贴图片文件");
      return;
    }

    const toUpload =
      Number.isFinite(remaining) ? files.slice(0, remaining) : files;
    const trimmedLabel = label.trim();
    setError(null);
    setUploading(true);
    try {
      for (const file of toUpload) {
        await onUploadImage(
          character.id,
          file,
          trimmedLabel || kindLabel,
          kind
        );
      }
      setLabel("");
      if (maxCount != null && files.length > toUpload.length) {
        setError(
          `${kindLabel}最多 ${maxCount} 张，已上传前 ${toUpload.length} 张。`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "上传失败，请重试");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const uploadFilesRef = useRef(uploadFiles);
  uploadFilesRef.current = uploadFiles;

  useEffect(() => {
    if (!enableWindowPaste) return;
    const handleWindowPaste = (e: ClipboardEvent) => {
      if (e.defaultPrevented) return;
      const files = extractImageFiles(e.clipboardData);
      if (files.length === 0) return;
      e.preventDefault();
      void uploadFilesRef.current(files);
    };

    window.addEventListener("paste", handleWindowPaste);
    return () => window.removeEventListener("paste", handleWindowPaste);
  }, [enableWindowPaste]);

  const handleDragOver = (e: React.DragEvent) => {
    if (isFull || uploading) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsDragging(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (isFull || uploading) return;
    void uploadFiles(e.dataTransfer.files);
  };

  const handleZonePaste = (e: React.ClipboardEvent) => {
    const files = extractImageFiles(e.clipboardData);
    if (files.length === 0) return;
    e.preventDefault();
    void uploadFiles(files);
  };

  return (
    <div className={layout === "wide" ? "space-y-3" : "space-y-2.5"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {layout === "wide" ? (
          <h3 className="text-sm font-semibold">
            {kindLabel}
            <span className="ml-1.5 text-xs font-normal text-muted-foreground">
              （{images.length}
              {maxCount != null ? `/${maxCount}` : ""}）
            </span>
          </h3>
        ) : (
          <Label className="text-xs">
            {kindLabel}（{images.length}
            {maxCount != null ? `/${maxCount}` : ""}）
          </Label>
        )}

        {layout === "wide" && (
          <Input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder={`上传标签（默认：${kindLabel}）`}
            disabled={isFull || uploading}
            className="h-7 w-48 text-xs"
          />
        )}
      </div>

      <div className="space-y-1.5">
        {layout === "compact" && (
          <Input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder={`标签（默认：${kindLabel}）`}
            disabled={isFull || uploading}
            className="h-8 text-xs"
          />
        )}

        <div
          role="button"
          tabIndex={isFull || uploading ? -1 : 0}
          onClick={() => {
            if (!isFull && !uploading) fileRef.current?.click();
          }}
          onKeyDown={(e) => {
            if (
              (e.key === "Enter" || e.key === " ") &&
              !isFull &&
              !uploading
            ) {
              e.preventDefault();
              fileRef.current?.click();
            }
          }}
          onPaste={handleZonePaste}
          onDragEnter={handleDragOver}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`flex items-center justify-center gap-2 rounded-lg border border-dashed text-center text-xs transition-colors ${
            layout === "wide" ? "flex-row px-4 py-3" : "flex-col gap-1 px-3 py-3"
          } ${
            isFull || uploading
              ? "cursor-not-allowed border-border/60 bg-muted/30 text-muted-foreground/60"
              : isDragging
                ? "cursor-copy border-primary bg-primary/10 text-primary"
                : "cursor-pointer border-border hover:border-primary/60 hover:bg-muted/40 text-muted-foreground"
          }`}
        >
          <Upload className="size-4 shrink-0" />
          <span>
            {uploading
              ? "上传中..."
              : isFull && maxCount != null
                ? `已达上限（${maxCount}/${maxCount}）`
                : isDragging
                  ? `松开即可上传${kindLabel}`
                  : "拖拽、粘贴图片到此处，或点击选择上传"}
          </span>
        </div>

        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => void uploadFiles(e.target.files)}
        />

        {isFull && maxCount != null && (
          <p className="text-[11px] text-amber-700 dark:text-amber-300">
            {kindLabel}最多 {maxCount} 张，请先删除一张再上传。
          </p>
        )}
        {error && (
          <p className="rounded-md bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
            {error}
          </p>
        )}
      </div>

      <ImageCardGrid
        images={images}
        characterId={character.id}
        layout={layout}
        onPreviewImage={onPreviewImage}
        onSetDefaultImage={onSetDefaultImage}
        onDeleteImage={onDeleteImage}
      />
    </div>
  );
}

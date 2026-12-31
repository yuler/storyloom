import { useId, useRef, useState, type ReactNode } from "react";
import type { CharacterImage } from "@storyloom/shared";
import {
  ClipboardPaste,
  Copy,
  Loader2,
  Pencil,
  Plus,
  Star,
  Trash2,
} from "lucide-react";
import { api } from "@/lib/api";
import {
  showPasteEmptyToast,
  showPasteErrorToast,
  showPasteUndoToast,
} from "@/lib/pasteWithUndo";
import { imageAspectClass, imageFitClass } from "@/lib/characterImageAspect";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|avif|bmp)$/i;

function isImageFile(file: File): boolean {
  return file.type.startsWith("image/") || IMAGE_EXT_RE.test(file.name);
}

function base64ToFile(name: string, mimeType: string, dataBase64: string): File {
  const binary = atob(dataBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new File([bytes], name, { type: mimeType });
}

async function readSystemClipboardImageFiles(): Promise<File[]> {
  try {
    const { files } = await api.assets.readClipboardImages();
    return files.map((f) => base64ToFile(f.name, f.mimeType, f.dataBase64));
  } catch {
    return [];
  }
}

export function extractClipboardImages(clipboard: DataTransfer | null): File[] {
  if (!clipboard) return [];
  const files: File[] = [];
  for (const item of Array.from(clipboard.items)) {
    if (item.kind === "file") {
      const file = item.getAsFile();
      if (file && isImageFile(file)) files.push(file);
    }
  }
  if (files.length === 0) {
    for (const file of Array.from(clipboard.files)) {
      if (isImageFile(file)) files.push(file);
    }
  }
  return files;
}

export async function readClipboardImageFiles(): Promise<File[]> {
  const systemFiles = await readSystemClipboardImageFiles();
  if (systemFiles.length > 0) return systemFiles;

  if (!navigator.clipboard?.read) {
    throw new Error("当前浏览器不支持一键读取剪贴板，请点击区域后按 Ctrl+V 粘贴");
  }
  const items = await navigator.clipboard.read();
  const files: File[] = [];
  for (const item of items) {
    const imgType = item.types.find((t) => t.startsWith("image/"));
    if (!imgType) continue;
    const blob = await item.getType(imgType);
    const ext = imgType.split("/")[1] || "png";
    files.push(new File([blob], `paste.${ext}`, { type: imgType }));
  }
  return files;
}

interface CharacterImageDropzoneProps {
  title?: string;
  description?: string;
  images: CharacterImage[];
  maxCount?: number;
  allowDefault?: boolean;
  emptyText?: string;
  headerActions?: ReactNode;
  onCopyImage?: (image: CharacterImage) => void | Promise<void>;
  onUploadFiles: (files: File[]) => Promise<string[] | void>;
  onRemoveImagesSilent?: (imageIds: string[]) => Promise<void>;
  onRenameImage: (imageId: string, label: string) => void;
  onSetDefaultImage?: (imageId: string) => void;
  onDeleteImage: (imageId: string) => void;
  onPreviewImage: (image: CharacterImage) => void;
}

export function CharacterImageDropzone({
  title,
  description,
  images,
  maxCount,
  allowDefault = false,
  emptyText,
  headerActions,
  onCopyImage,
  onUploadFiles,
  onRemoveImagesSilent,
  onRenameImage,
  onSetDefaultImage,
  onDeleteImage,
  onPreviewImage,
}: CharacterImageDropzoneProps) {
  const [uploading, setUploading] = useState(false);
  const pasteKey = useId();
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingLabel, setEditingLabel] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const remaining = maxCount != null ? maxCount - images.length : Infinity;
  const isFull = remaining <= 0;

  const handleFiles = async (
    fileList: FileList | File[] | null | undefined,
    options?: { isPaste?: boolean }
  ) => {
    if (!fileList || fileList.length === 0 || isFull || uploading) return;
    const files = Array.from(fileList).filter(isImageFile);
    if (files.length === 0) {
      if (options?.isPaste) {
        showPasteEmptyToast("image");
      } else {
        setError("请选择、拖入或粘贴图片文件");
      }
      return;
    }
    const toUpload = Number.isFinite(remaining)
      ? files.slice(0, remaining)
      : files;
    setError(null);
    setUploading(true);
    try {
      const createdIds = await onUploadFiles(toUpload);
      if (maxCount != null && files.length > toUpload.length) {
        setError(`最多 ${maxCount} 张，已上传前 ${toUpload.length} 张。`);
      }
      if (
        options?.isPaste &&
        Array.isArray(createdIds) &&
        createdIds.length > 0 &&
        onRemoveImagesSilent
      ) {
        showPasteUndoToast({
          key: `character-images:${pasteKey}`,
          count: createdIds.length,
          kind: "image",
          undo: () => onRemoveImagesSilent(createdIds),
        });
      }
    } catch (err) {
      if (options?.isPaste) {
        showPasteErrorToast(err, "粘贴图片失败");
      } else {
        setError(err instanceof Error ? err.message : "上传失败，请重试");
      }
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const handlePasteButton = async () => {
    if (isFull || uploading) return;
    setError(null);
    try {
      const files = await readClipboardImageFiles();
      if (files.length === 0) {
        showPasteEmptyToast("image");
        return;
      }
      await handleFiles(files, { isPaste: true });
    } catch (err) {
      showPasteErrorToast(err, "粘贴图片失败");
    }
  };

  const handleContainerPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    if (isFull || uploading) return;
    const target = e.target as HTMLElement | null;
    const isTextInput =
      target?.tagName === "INPUT" || target?.tagName === "TEXTAREA";

    const directFiles = extractClipboardImages(e.clipboardData);
    if (directFiles.length > 1) {
      e.preventDefault();
      void handleFiles(directFiles, { isPaste: true });
      return;
    }

    if (isTextInput) {
      if (directFiles.length > 0) {
        e.preventDefault();
        void handleFiles(directFiles, { isPaste: true });
      }
      return;
    }

    // 单张或浏览器未暴露多文件 uri-list 时，尝试读取系统剪贴板多图
    const hasPlainText =
      directFiles.length === 0 &&
      !e.clipboardData.types.includes("text/uri-list") &&
      e.clipboardData.getData("text/plain").trim().length > 0;
    if (hasPlainText) return;

    e.preventDefault();
    void (async () => {
      const systemFiles = await readSystemClipboardImageFiles();
      const chosen =
        systemFiles.length > directFiles.length ? systemFiles : directFiles;
      if (chosen.length > 0) {
        await handleFiles(chosen, { isPaste: true });
      }
    })();
  };

  const startRename = (img: CharacterImage) => {
    setEditingId(img.id);
    setEditingLabel(img.label);
  };

  const commitRename = (img: CharacterImage) => {
    const trimmed = editingLabel.trim();
    setEditingId(null);
    if (trimmed && trimmed !== img.label) {
      onRenameImage(img.id, trimmed);
    }
  };

  const canDropFiles = (dt: DataTransfer) =>
    !isFull && !uploading && Array.from(dt.types).includes("Files");

  return (
    <div
      tabIndex={0}
      onPaste={handleContainerPaste}
      onDragEnter={(e) => {
        if (!canDropFiles(e.dataTransfer)) return;
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragOver={(e) => {
        if (!canDropFiles(e.dataTransfer)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        if (!isDragging) setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsDragging(false);
        }
      }}
      onDrop={(e) => {
        if (!canDropFiles(e.dataTransfer)) return;
        e.preventDefault();
        setIsDragging(false);
        void handleFiles(e.dataTransfer.files);
      }}
      className={`-m-2 space-y-3 rounded-lg p-2 transition-colors focus-visible:outline-none ${
        isDragging ? "bg-primary/5 outline-2 outline-dashed outline-primary/60" : ""
      }`}
    >
      {(title || description) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            {title && (
              <h3 className="text-sm font-semibold">
                {title}
                <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                  （{images.length}
                  {maxCount != null ? `/${maxCount}` : ""}）
                </span>
              </h3>
            )}
            {description && (
              <p className="mt-0.5 text-xs text-muted-foreground">
                {description}
              </p>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {headerActions}
            {!isFull && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={uploading}
                onClick={() => void handlePasteButton()}
                title="一键粘贴剪贴板中的单张或多张图片"
                className="h-7 gap-1.5 px-2.5 text-xs"
              >
                <ClipboardPaste className="size-3.5" />
                粘贴图片
              </Button>
            )}
          </div>
        </div>
      )}

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => void handleFiles(e.target.files)}
      />

      {error && (
        <p className="rounded-md bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
          {error}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {images.map((img) => (
          <div
            key={img.id}
            className="group overflow-hidden rounded-xl border bg-background transition-colors hover:border-primary/60"
          >
            <button
              type="button"
              onClick={() => onPreviewImage(img)}
              className={`block ${imageAspectClass(img)} w-full overflow-hidden bg-muted text-left`}
            >
              {img.assetUrl && (
                <img
                  src={img.assetUrl}
                  alt={img.label}
                  className={`size-full ${imageFitClass(img)} transition-transform duration-200 group-hover:scale-105`}
                />
              )}
            </button>
            <div className="flex items-center justify-between gap-1 px-2.5 py-2">
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                {editingId === img.id ? (
                  <Input
                    autoFocus
                    value={editingLabel}
                    onChange={(e) => setEditingLabel(e.target.value)}
                    onBlur={() => commitRename(img)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitRename(img);
                      if (e.key === "Escape") setEditingId(null);
                    }}
                    className="h-6 px-1.5 text-xs"
                  />
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => startRename(img)}
                      title="点击修改标签"
                      className="flex min-w-0 items-center gap-1 truncate text-xs font-medium hover:text-primary"
                    >
                      <span className="truncate">{img.label}</span>
                      <Pencil className="size-2.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-60" />
                    </button>
                    {allowDefault && img.isDefault && (
                      <Badge
                        variant="secondary"
                        className="h-4 shrink-0 px-1.5 text-[10px]"
                      >
                        默认
                      </Badge>
                    )}
                  </>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                {onCopyImage && (
                  <button
                    type="button"
                    onClick={() => void onCopyImage(img)}
                    className="rounded p-1 text-muted-foreground hover:text-primary"
                    title="复制这张图"
                  >
                    <Copy className="size-3.5" />
                  </button>
                )}
                {allowDefault && onSetDefaultImage && !img.isDefault && (
                  <button
                    type="button"
                    onClick={() => onSetDefaultImage(img.id)}
                    className="rounded p-1 text-muted-foreground hover:text-amber-500"
                    title="设为默认参考图"
                  >
                    <Star className="size-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onDeleteImage(img.id)}
                  className="rounded p-1 text-muted-foreground hover:text-destructive"
                  title="删除图片"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            </div>
          </div>
        ))}

        {!isFull && (
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className={`flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed px-3 py-6 text-center transition-colors ${
              images.length === 0 ? "aspect-square" : "min-h-[180px]"
            } ${
              uploading
                ? "cursor-not-allowed border-border/60 bg-muted/30 text-muted-foreground/60"
                : isDragging
                  ? "cursor-copy border-primary bg-primary/10 text-primary"
                  : "cursor-pointer border-border text-muted-foreground hover:border-primary/60 hover:bg-muted/40 hover:text-foreground"
            }`}
          >
            {uploading ? (
              <Loader2 className="size-5 animate-spin" />
            ) : (
              <Plus className="size-5" />
            )}
            <span className="text-xs font-medium">
              {uploading
                ? "上传中..."
                : isDragging
                  ? "松开即可上传"
                  : "添加照片"}
            </span>
            {!uploading && !isDragging && (
              <span className="text-[11px] text-muted-foreground/80">
                点击 / 拖拽 / Ctrl+V（支持多张）
              </span>
            )}
          </button>
        )}
      </div>

      {images.length === 0 && emptyText && (
        <p className="text-xs text-muted-foreground/70">{emptyText}</p>
      )}
    </div>
  );
}

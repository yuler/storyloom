import { useEffect, useRef, useState } from "react";
import {
  describeAspectRatio,
  PROJECT_ASSET_KIND_LABELS,
  type ProjectAsset,
  type ProjectAssetImage,
  type ProjectAssetKind,
} from "@storyloom/shared";
import {
  Check,
  ClipboardPaste,
  Copy,
  Image as ImageIcon,
  ImagePlus,
  Layers,
  Loader2,
  Star,
  Trash2,
  ZoomIn,
} from "lucide-react";
import { PROJECT_ASSET_KIND_OPTIONS } from "@/components/assets/useProjectAssetsController";
import {
  extractClipboardImages,
  readClipboardImageFiles,
} from "@/components/characters/CharacterImageDropzone";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { isEditableEventTarget, isMediaFile } from "@/lib/mediaClipboard";
import {
  showPasteEmptyToast,
  showPasteErrorToast,
} from "@/lib/pasteWithUndo";

interface ProjectAssetDetailCardsProps {
  asset: ProjectAsset;
  targetAspect?: { width: number; height: number };
  uploading: boolean;
  copied: boolean;
  pasteEnabled?: boolean;
  onUpdate: (patch: {
    kind?: ProjectAssetKind;
    name?: string;
    description?: string;
    imagePrompt?: string;
  }) => void;
  onDelete: () => void;
  onCopyPrompt: () => void;
  onUploadFiles: (files: File[], options?: { isPaste?: boolean }) => void;
  onSetDefaultImage: (imageId: string) => void;
  onDeleteImage: (imageId: string) => void;
  onPreviewImage: (image: ProjectAssetImage) => void;
}

export function ProjectAssetDetailCards({
  asset,
  targetAspect,
  uploading,
  copied,
  pasteEnabled = true,
  onUpdate,
  onDelete,
  onCopyPrompt,
  onUploadFiles,
  onSetDefaultImage,
  onDeleteImage,
  onPreviewImage,
}: ProjectAssetDetailCardsProps) {
  const [name, setName] = useState(asset.name);
  const [description, setDescription] = useState(asset.description);
  const [imagePrompt, setImagePrompt] = useState(asset.imagePrompt);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const targetInfo = describeAspectRatio(
    targetAspect?.width,
    targetAspect?.height
  );

  useEffect(() => {
    setName(asset.name);
    setDescription(asset.description);
    setImagePrompt(asset.imagePrompt);
  }, [asset.id, asset.name, asset.description, asset.imagePrompt]);

  // Global Cmd+V / Ctrl+V paste upload when viewing this asset
  useEffect(() => {
    if (!pasteEnabled) return;
    const handleWindowPaste = (e: ClipboardEvent) => {
      if (uploading) return;
      const directFiles = extractClipboardImages(e.clipboardData);
      if (directFiles.length > 0) {
        e.preventDefault();
        onUploadFiles(directFiles, { isPaste: true });
        return;
      }
      if (isEditableEventTarget(e.target)) return;
      const hasPlainText =
        !e.clipboardData?.types.includes("text/uri-list") &&
        (e.clipboardData?.getData("text/plain")?.trim().length ?? 0) > 0;
      if (hasPlainText) return;

      void (async () => {
        try {
          const files = await readClipboardImageFiles();
          if (files.length > 0) {
            onUploadFiles(files, { isPaste: true });
          }
        } catch {
          // Ignore silent fallback errors on global paste
        }
      })();
    };
    window.addEventListener("paste", handleWindowPaste);
    return () => window.removeEventListener("paste", handleWindowPaste);
  }, [onUploadFiles, pasteEnabled, uploading]);

  const handlePasteButton = async () => {
    if (uploading) return;
    try {
      const files = await readClipboardImageFiles();
      if (files.length === 0) {
        showPasteEmptyToast("image");
        return;
      }
      onUploadFiles(files, { isPaste: true });
    } catch (err) {
      showPasteErrorToast(err, "粘贴图片失败");
    }
  };

  const canDropFiles = (dt: DataTransfer) =>
    !uploading && Array.from(dt.types).includes("Files");

  return (
    <div className="space-y-5">
      {/* Card 1: Basic Info & Image Prompt */}
      <section className="space-y-4 rounded-xl border bg-card p-5 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
              <Layers className="size-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold">基础信息与出图 Prompt</h2>
              <p className="text-xs text-muted-foreground">
                编辑素材分类、视觉设定与 Gemini 参考图提示词，失焦后自动保存
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              onClick={onCopyPrompt}
            >
              {copied ? (
                <Check className="size-3.5 text-emerald-600" />
              ) : (
                <Copy className="size-3.5" />
              )}
              {copied ? "已复制" : "复制出图 Prompt"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 gap-1 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={onDelete}
            >
              <Trash2 className="size-3.5" />
              删除
            </Button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="asset-detail-kind" className="text-xs">
              分类
            </Label>
            <Select
              value={asset.kind}
              onValueChange={(v) => onUpdate({ kind: v as ProjectAssetKind })}
            >
              <SelectTrigger id="asset-detail-kind" className="h-9 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PROJECT_ASSET_KIND_OPTIONS.map((k) => (
                  <SelectItem key={k} value={k}>
                    {PROJECT_ASSET_KIND_LABELS[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="asset-detail-name" className="text-xs">
              素材名称
            </Label>
            <Input
              id="asset-detail-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => {
                const trimmed = name.trim();
                if (trimmed && trimmed !== asset.name) {
                  onUpdate({ name: trimmed });
                } else if (!trimmed) {
                  setName(asset.name);
                }
              }}
              className="h-9 text-xs font-medium"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="asset-detail-description" className="text-xs">
            视觉设定描述
          </Label>
          <Textarea
            id="asset-detail-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            onBlur={() => {
              if (description !== asset.description) {
                onUpdate({ description });
              }
            }}
            rows={3}
            placeholder="描述空间结构、材质、色调、光影或核心细节..."
            className="resize-y text-xs leading-relaxed"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="asset-detail-prompt" className="text-xs">
            Gemini 设定图 Prompt
          </Label>
          <Textarea
            id="asset-detail-prompt"
            value={imagePrompt}
            onChange={(e) => setImagePrompt(e.target.value)}
            onBlur={() => {
              if (imagePrompt !== asset.imagePrompt) {
                onUpdate({ imagePrompt });
              }
            }}
            rows={4}
            placeholder={`给 Gemini 生成 ${targetInfo.label} 纯净参考图的出图描述...`}
            className="resize-y text-xs leading-relaxed"
          />
        </div>
      </section>

      {/* Card 2: Reference Image Gallery */}
      <section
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
          const files = Array.from(e.dataTransfer.files).filter((f) =>
            isMediaFile(f, "image")
          );
          if (files.length === 0) {
            toast.add({ type: "info", title: "请拖入图片文件" });
            return;
          }
          onUploadFiles(files);
        }}
        className={`space-y-4 rounded-xl border bg-card p-5 shadow-xs transition-colors ${
          isDragging
            ? "border-primary bg-primary/5 ring-2 ring-primary/20"
            : ""
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
              <ImageIcon className="size-4" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold">设定图库</h2>
                <Badge
                  variant="secondary"
                  className="h-5 px-1.5 text-[10px] tabular-nums"
                >
                  {asset.images.length} 张
                </Badge>
                <Badge
                  variant="outline"
                  className="h-5 px-1.5 font-mono text-[10px] text-muted-foreground"
                >
                  建议 {targetInfo.label}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                默认主图将在关键帧生成时作为参考带入；支持点击放大预览、拖拽或
                Cmd+V 粘贴上传
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []).filter((f) =>
                  isMediaFile(f, "image")
                );
                if (files.length > 0) onUploadFiles(files);
                e.target.value = "";
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={uploading}
              className="h-8 gap-1.5 text-xs"
              onClick={() => void handlePasteButton()}
            >
              <ClipboardPaste className="size-3.5" />
              粘贴图片
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={uploading}
              className="h-8 gap-1.5 text-xs"
              onClick={() => fileInputRef.current?.click()}
            >
              {uploading ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <ImagePlus className="size-3.5" />
              )}
              上传设定图
            </Button>
          </div>
        </div>

        {asset.images.length === 0 ? (
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className={`flex w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-12 text-center transition-colors ${
              isDragging
                ? "border-primary bg-primary/10 text-primary"
                : "border-border bg-muted/20 text-muted-foreground hover:border-primary/60 hover:bg-muted/40 hover:text-foreground"
            }`}
          >
            {uploading ? (
              <Loader2 className="size-6 animate-spin text-primary" />
            ) : (
              <ImagePlus className="size-6 opacity-70" />
            )}
            <div className="space-y-1">
              <p className="text-xs font-medium">
                {uploading
                  ? "正在上传设定图..."
                  : isDragging
                    ? "松开即可上传设定图"
                    : "暂无设定图 · 点击选择、拖入图片或按 Cmd+V 粘贴"}
              </p>
              <p className="text-[11px] text-muted-foreground/80">
                也可复制上方 Prompt 去 Gemini 生成后，用浏览器插件一键回传
              </p>
            </div>
          </button>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {asset.images.map((img) => (
              <div
                key={img.id}
                className={`group overflow-hidden rounded-xl border bg-background transition-colors ${
                  img.isDefault
                    ? "border-primary ring-2 ring-primary/20"
                    : "hover:border-primary/50"
                }`}
              >
                <button
                  type="button"
                  onClick={() => onPreviewImage(img)}
                  className="relative flex aspect-video w-full items-center justify-center overflow-hidden bg-muted/50 text-left"
                >
                  {img.assetUrl && (
                    <img
                      src={img.assetUrl}
                      alt={img.label}
                      className="size-full object-contain transition-transform duration-200 group-hover:scale-[1.02]"
                    />
                  )}
                  <span className="pointer-events-none absolute right-2 top-2 grid size-6 place-items-center rounded-md bg-background/85 text-foreground opacity-0 shadow-xs backdrop-blur-xs transition-opacity group-hover:opacity-100">
                    <ZoomIn className="size-3.5" />
                  </span>
                </button>
                <div className="flex items-center justify-between gap-1.5 border-t px-2.5 py-2 text-[11px]">
                  <span
                    className="truncate font-medium text-muted-foreground"
                    title={img.label}
                  >
                    {img.label}
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    {img.isDefault ? (
                      <Badge
                        variant="default"
                        className="h-5 px-1.5 text-[10px]"
                      >
                        默认主图
                      </Badge>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 px-1.5 text-[10px]"
                        onClick={() => onSetDefaultImage(img.id)}
                      >
                        <Star className="mr-0.5 size-3" />
                        设为主图
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label="删除设定图"
                      className="size-6 text-muted-foreground hover:text-destructive"
                      onClick={() => onDeleteImage(img.id)}
                    >
                      <Trash2 className="size-3" />
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

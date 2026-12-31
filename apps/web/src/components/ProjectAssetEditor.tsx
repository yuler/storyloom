import { useState } from "react";
import {
  describeAspectRatio,
  PROJECT_ASSET_KIND_LABELS,
  type ProjectAsset,
  type ProjectAssetImage,
  type ProjectAssetKind,
} from "@storyloom/shared";
import { Check, Copy, ImagePlus, Loader2, Star, Trash2 } from "lucide-react";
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

const KIND_OPTIONS: ProjectAssetKind[] = ["scene", "prop", "element"];

export interface ProjectAssetEditorProps {
  asset: ProjectAsset;
  targetAspect?: { width: number; height: number };
  uploading: boolean;
  copied: boolean;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  onUpdate: (patch: {
    kind?: ProjectAssetKind;
    name?: string;
    description?: string;
    imagePrompt?: string;
  }) => void;
  onDelete: () => void;
  onCopyPrompt: () => void;
  onUploadFile: (file: File) => void;
  onSetDefaultImage: (imageId: string) => void;
  onDeleteImage: (imageId: string) => void;
  onPreviewImage?: (image: ProjectAssetImage) => void;
}

export function ProjectAssetEditor({
  asset,
  targetAspect,
  uploading,
  copied,
  fileInputRef,
  onUpdate,
  onDelete,
  onCopyPrompt,
  onUploadFile,
  onSetDefaultImage,
  onDeleteImage,
  onPreviewImage,
}: ProjectAssetEditorProps) {
  const [name, setName] = useState(asset.name);
  const [description, setDescription] = useState(asset.description);
  const [imagePrompt, setImagePrompt] = useState(asset.imagePrompt);
  const targetInfo = describeAspectRatio(
    targetAspect?.width,
    targetAspect?.height
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Select
            value={asset.kind}
            onValueChange={(v) => onUpdate({ kind: v as ProjectAssetKind })}
          >
            <SelectTrigger className="h-8 w-24 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {KIND_OPTIONS.map((k) => (
                <SelectItem key={k} value={k}>
                  {PROJECT_ASSET_KIND_LABELS[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => {
              const trimmed = name.trim();
              if (trimmed && trimmed !== asset.name) onUpdate({ name: trimmed });
            }}
            className="h-8 w-56 text-sm font-medium"
          />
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
            className="h-8 text-xs text-destructive hover:text-destructive"
            onClick={onDelete}
          >
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs">视觉设定描述</Label>
        <Textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          onBlur={() => {
            if (description !== asset.description) onUpdate({ description });
          }}
          rows={2}
          placeholder="材质、色调、空间特征..."
          className="text-xs"
        />
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs">Gemini 设定图 Prompt</Label>
        <Textarea
          value={imagePrompt}
          onChange={(e) => setImagePrompt(e.target.value)}
          onBlur={() => {
            if (imagePrompt !== asset.imagePrompt) onUpdate({ imagePrompt });
          }}
          rows={3}
          placeholder={`给 Gemini 生成 ${targetInfo.label} 纯净参考图的出图描述...`}
          className="text-xs"
        />
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label className="text-xs">
            设定图版本（{asset.images.length} 张 · 默认主图将用于关键帧参考）
          </Label>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onUploadFile(file);
              e.target.value = "";
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={uploading}
            className="h-7 gap-1 text-xs"
            onClick={() => fileInputRef.current?.click()}
          >
            {uploading ? (
              <Loader2 className="size-3 animate-spin" />
            ) : (
              <ImagePlus className="size-3.5" />
            )}
            上传设定图
          </Button>
        </div>

        {asset.images.length === 0 ? (
          <div className="rounded-lg border border-dashed bg-muted/20 py-8 text-center text-xs text-muted-foreground">
            暂无设定图。可复制上方 Prompt 去 Gemini 生成后，用浏览器插件一键回传，或点击「上传设定图」。
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            {asset.images.map((img) => (
              <div
                key={img.id}
                className={`overflow-hidden rounded-lg border bg-background ${
                  img.isDefault ? "ring-2 ring-primary" : ""
                }`}
              >
                <button
                  type="button"
                  disabled={!onPreviewImage || !img.assetUrl}
                  onClick={() => onPreviewImage?.(img)}
                  className={`flex w-full items-center justify-center bg-muted ${
                    img.assetUrl ? "" : "aspect-video"
                  } ${onPreviewImage ? "cursor-pointer" : "cursor-default"}`}
                >
                  {img.assetUrl && (
                    <img
                      src={img.assetUrl}
                      alt={img.label}
                      className="block h-auto max-h-72 w-full object-contain"
                    />
                  )}
                </button>
                <div className="flex items-center justify-between gap-1 px-2 py-1.5 text-[11px]">
                  <span className="truncate text-muted-foreground">
                    {img.label}
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    {img.isDefault ? (
                      <Badge variant="default" className="h-5 px-1.5 text-[10px]">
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
      </div>
    </div>
  );
}

import { useState } from "react";
import {
  CHARACTER_IMAGE_KIND_LABELS,
  MAX_SHOT_REF_IMAGES,
  type Character,
  type CharacterImage,
} from "@storyloom/shared";
import { Check, ChevronDown, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  describeNodeDefaultSource,
  resolveNodeImages,
  type ResolveNodeImagesContext,
} from "@/lib/characterRefs";
import { imageAspectClass, imageFitClass } from "@/lib/characterImageAspect";

interface NodeImagePickerProps {
  character: Character;
  imageIds?: string[];
  imageId?: string;
  characterRefsContext?: ResolveNodeImagesContext;
  onChange: (imageIds: string[] | undefined) => void;
}

export function NodeImagePicker({
  character,
  imageIds,
  imageId,
  characterRefsContext,
  onChange,
}: NodeImagePickerProps) {
  const [showOther, setShowOther] = useState(false);
  const selected = resolveNodeImages(
    character,
    { imageIds, imageId },
    characterRefsContext
  );
  const defaultSourceLabel = describeNodeDefaultSource(
    character,
    characterRefsContext
  );
  const selectedIds = new Set(selected.map((img) => img.id));
  const followingDefault = imageIds === undefined && !imageId;
  const full = selected.length >= MAX_SHOT_REF_IMAGES;

  const toggle = (id: string) => {
    const next = selectedIds.has(id)
      ? selected.map((img) => img.id).filter((x) => x !== id)
      : [...selected.map((img) => img.id), id];
    onChange(next.length > 0 ? next : undefined);
  };

  const portraits = character.images.filter((i) => i.kind === "portrait");
  const otherImages = character.images.filter(
    (i) => i.kind === "real" || i.kind === "avatar"
  );

  const renderGrid = (list: CharacterImage[], cols = "grid-cols-3") => (
    <div className={`grid ${cols} gap-1.5`}>
      {list.map((img) => {
        const isSelected = selectedIds.has(img.id);
        const disabled = !isSelected && full;
        return (
          <button
            key={img.id}
            type="button"
            disabled={disabled}
            onClick={() => toggle(img.id)}
            title={`${CHARACTER_IMAGE_KIND_LABELS[img.kind]} · ${img.label}`}
            className={`relative overflow-hidden rounded-md border text-left disabled:opacity-40 ${
              isSelected
                ? "border-primary ring-2 ring-primary/30"
                : "border-border"
            }`}
          >
            <div className={`${imageAspectClass(img)} w-full bg-muted`}>
              {img.assetUrl && (
                <img
                  src={img.assetUrl}
                  alt={img.label}
                  className={`size-full ${imageFitClass(img)}`}
                />
              )}
            </div>
            <div className="truncate px-1 py-0.5 text-[9px]">{img.label}</div>
            {isSelected && (
              <span className="absolute right-0.5 top-0.5 rounded-full bg-primary p-0.5 text-primary-foreground">
                <Check className="size-2.5" />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-2.5 rounded-lg border bg-amber-500/5 p-2.5">
      <div className="flex items-center justify-between">
        <Label className="text-xs">
          发送给分镜的参考图 ({selected.length}/{MAX_SHOT_REF_IMAGES})
        </Label>
        {!followingDefault && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-5 px-1.5 text-[10px]"
            onClick={() => onChange(undefined)}
          >
            跟随默认
          </Button>
        )}
      </div>

      {portraits.length > 0 && (
        <div className="space-y-1">
          <div className="text-[10px] font-medium text-muted-foreground">
            人物定妆照
          </div>
          {renderGrid(portraits, "grid-cols-2")}
        </div>
      )}

      {otherImages.length > 0 && (
        <div className="space-y-1 pt-0.5">
          <button
            type="button"
            onClick={() => setShowOther((v) => !v)}
            className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground"
          >
            {showOther ? (
              <ChevronDown className="size-3" />
            ) : (
              <ChevronRight className="size-3" />
            )}
            真实照片 / Q 版头像（{otherImages.length}）
          </button>
          {showOther && renderGrid(otherImages)}
        </div>
      )}

      {followingDefault && (
        <p className="text-[10px] text-muted-foreground">
          当前跟随{defaultSourceLabel}，点击图片可改为节点自选。
        </p>
      )}
    </div>
  );
}

import {
  formatFrameAnchorLabel,
  PROJECT_ASSET_KIND_LABELS,
  resolveCharacterStyling,
  resolveShotKeyframes,
  type Character,
  type CharacterStyling,
  type ProjectCastMember,
  type StoryboardCharacterRef,
  type StoryboardProjectAssetRef,
  type StoryboardShotPlan,
} from "@storyloom/shared";
import { Check, ChevronLeft, ChevronRight, Copy, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useHotkeys } from "@/hooks/useHotkeys";
import type { StoryboardPreviewImage } from "./StoryboardCharacterBar";

export type StoryboardPreviewSource =
  | "shots"
  | "characters"
  | "assets"
  | "formCharacters";

export function buildStoryboardPreviewGallery(
  source: StoryboardPreviewSource,
  params: {
    shots: readonly StoryboardShotPlan[];
    characterRefs: readonly StoryboardCharacterRef[];
    projectAssetRefs: readonly StoryboardProjectAssetRef[];
    selectedCharIds: readonly string[];
    characterStylingMap: Readonly<Record<string, CharacterStyling>>;
    charactersById: ReadonlyMap<string, Character>;
    projectCast?: readonly ProjectCastMember[];
  }
): StoryboardPreviewImage[] {
  switch (source) {
    case "shots": {
      const items: StoryboardPreviewImage[] = [];
      for (const shot of params.shots) {
        if ((shot.mode ?? "i2v") === "ref2va") continue;
        for (const kf of resolveShotKeyframes(shot)) {
          if (!kf.assetUrl) continue;
          items.push({
            key: `shot:${shot.id}:${kf.role}`,
            url: kf.assetUrl,
            title: `镜 ${shot.order}：${shot.title}`,
            subtitle: formatFrameAnchorLabel(kf.role, kf.position),
          });
        }
      }
      return items;
    }
    case "characters":
      return params.characterRefs.flatMap((ref) =>
        ref.portraitImage?.assetUrl
          ? [
              {
                key: `char:${ref.character.id}`,
                url: ref.portraitImage.assetUrl,
                title: `${ref.character.name} · ${ref.portraitImage.label || "定妆照"}`,
                subtitle:
                  ref.portraitImageIndex !== null
                    ? `图 ${ref.portraitImageIndex} · 人物定妆照`
                    : "人物定妆照",
              },
            ]
          : []
      );
    case "assets":
      return params.projectAssetRefs.flatMap((ref) =>
        ref.image?.assetUrl
          ? [
              {
                key: `asset:${ref.projectAsset.id}`,
                url: ref.image.assetUrl,
                title: `${PROJECT_ASSET_KIND_LABELS[ref.projectAsset.kind]} · ${ref.projectAsset.name}`,
                subtitle:
                  ref.imageIndex !== null
                    ? `图 ${ref.imageIndex} · ${ref.image.label}`
                    : ref.image.label,
              },
            ]
          : []
      );
    case "formCharacters": {
      const castByCharId = new Map(
        (params.projectCast ?? []).map((m) => [m.characterId, m])
      );
      return params.selectedCharIds.flatMap((charId) => {
        const ch = params.charactersById.get(charId);
        if (!ch) return [];
        const current = resolveCharacterStyling(ch, {
          projectCast: castByCharId.get(charId),
          episodeStyling: params.characterStylingMap[charId],
        });
        if (!current.portraitImage?.assetUrl) return [];
        return [
          {
            key: `form-char:${charId}`,
            url: current.portraitImage.assetUrl,
            title: `${ch.name} · ${current.portraitImage.label || "定妆照"}`,
            subtitle: "人物定妆照",
          },
        ];
      });
    }
  }
}

interface StoryboardImagePreviewDialogProps {
  image: StoryboardPreviewImage | null;
  gallery?: StoryboardPreviewImage[];
  copying: boolean;
  copied: boolean;
  onClose: () => void;
  onSelectImage?: (image: StoryboardPreviewImage) => void;
  onCopy: (url: string) => void;
}

export function StoryboardImagePreviewDialog({
  image,
  gallery = [],
  copying,
  copied,
  onClose,
  onSelectImage,
  onCopy,
}: StoryboardImagePreviewDialogProps) {
  const index =
    image && gallery.length > 0
      ? gallery.findIndex((item) =>
          image.key && item.key
            ? item.key === image.key
            : item.url === image.url
        )
      : -1;
  const canNavigate =
    gallery.length > 1 && index >= 0 && Boolean(onSelectImage);

  const showAdjacent = (delta: number) => {
    if (!canNavigate || !onSelectImage) return;
    const next = (index + delta + gallery.length) % gallery.length;
    const nextImage = gallery[next];
    if (nextImage) onSelectImage(nextImage);
  };

  useHotkeys(
    [
      {
        key: "ArrowLeft",
        preventDefault: true,
        handler: () => showAdjacent(-1),
      },
      {
        key: "ArrowRight",
        preventDefault: true,
        handler: () => showAdjacent(1),
      },
    ],
    { scope: "dialog", enabled: Boolean(image && canNavigate) }
  );

  return (
    <Dialog
      open={image !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center justify-between gap-2 pr-6 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span>{image?.title}</span>
              {image?.subtitle && (
                <Badge variant="secondary" className="text-[11px] font-normal">
                  {image.subtitle}
                </Badge>
              )}
              {canNavigate && (
                <span className="text-[11px] font-normal tabular-nums text-muted-foreground">
                  {index + 1} / {gallery.length}
                </span>
              )}
            </div>
            {image && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={copying}
                onClick={() => onCopy(image.url)}
                className="h-7 gap-1.5 px-2.5 text-xs"
              >
                {copying ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : copied ? (
                  <Check className="size-3 text-emerald-600" />
                ) : (
                  <Copy className="size-3" />
                )}
                {copied ? "已复制图片" : "复制图片"}
              </Button>
            )}
          </DialogTitle>
        </DialogHeader>
        {image && (
          <div className="relative flex max-h-[75vh] items-center justify-center overflow-hidden rounded-lg bg-muted/40">
            {canNavigate && (
              <Button
                type="button"
                variant="secondary"
                size="icon-sm"
                aria-label="上一张图片"
                title="上一张（←）"
                onClick={() => showAdjacent(-1)}
                className="absolute left-2 top-1/2 z-10 -translate-y-1/2 bg-background/90 shadow-sm"
              >
                <ChevronLeft className="size-4" />
              </Button>
            )}
            <img
              src={image.url}
              alt={image.title}
              className="max-h-[75vh] max-w-full object-contain"
            />
            {canNavigate && (
              <Button
                type="button"
                variant="secondary"
                size="icon-sm"
                aria-label="下一张图片"
                title="下一张（→）"
                onClick={() => showAdjacent(1)}
                className="absolute right-2 top-1/2 z-10 -translate-y-1/2 bg-background/90 shadow-sm"
              >
                <ChevronRight className="size-4" />
              </Button>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

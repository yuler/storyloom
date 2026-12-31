import type { ProjectAssetImage } from "@storyloom/shared";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useHotkeys } from "@/hooks/useHotkeys";

interface ProjectAssetImagePreviewDialogProps {
  assetName?: string;
  image: ProjectAssetImage | null;
  gallery: ProjectAssetImage[];
  onOpenChange: (open: boolean) => void;
  onSelectImage: (image: ProjectAssetImage) => void;
}

export function ProjectAssetImagePreviewDialog({
  assetName,
  image,
  gallery,
  onOpenChange,
  onSelectImage,
}: ProjectAssetImagePreviewDialogProps) {
  const index = image
    ? gallery.findIndex((item) => item.id === image.id)
    : -1;
  const canNavigate = gallery.length > 1 && index >= 0;

  const showAdjacent = (delta: number) => {
    if (!canNavigate) return;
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
    <Dialog open={image !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2 pr-8 text-sm">
            <span>
              {assetName ? `${assetName} · ` : ""}
              {image?.label}
            </span>
            {image?.isDefault && (
              <Badge variant="default" className="h-5 px-1.5 text-[10px]">
                默认主图
              </Badge>
            )}
            {canNavigate && (
              <span className="text-[11px] font-normal text-muted-foreground">
                {index + 1} / {gallery.length}
              </span>
            )}
          </DialogTitle>
        </DialogHeader>
        {image?.assetUrl && (
          <div className="relative flex max-h-[78vh] items-center justify-center overflow-hidden rounded-lg bg-muted/40">
            {canNavigate && (
              <Button
                type="button"
                variant="secondary"
                size="icon-sm"
                aria-label="上一张设定图"
                title="上一张（←）"
                onClick={() => showAdjacent(-1)}
                className="absolute left-2 top-1/2 z-10 -translate-y-1/2 bg-background/90 shadow-sm"
              >
                <ChevronLeft className="size-4" />
              </Button>
            )}
            <img
              src={image.assetUrl}
              alt={image.label}
              className="max-h-[78vh] max-w-full object-contain"
            />
            {canNavigate && (
              <Button
                type="button"
                variant="secondary"
                size="icon-sm"
                aria-label="下一张设定图"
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

import { useEffect } from "react";
import {
  CHARACTER_IMAGE_KIND_LABELS,
  type CharacterImage,
} from "@storyloom/shared";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface CharacterImagePreviewDialogProps {
  image: CharacterImage | null;
  gallery: CharacterImage[];
  onOpenChange: (open: boolean) => void;
  onSelectImage: (image: CharacterImage) => void;
}

export function CharacterImagePreviewDialog({
  image,
  gallery,
  onOpenChange,
  onSelectImage,
}: CharacterImagePreviewDialogProps) {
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

  useEffect(() => {
    if (!image || !canNavigate) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        showAdjacent(-1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        showAdjacent(1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [image, canNavigate, index, gallery, onSelectImage]);

  return (
    <Dialog
      open={image !== null}
      onOpenChange={onOpenChange}
    >
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 pr-8 text-sm">
            <span>{image?.label}</span>
            {image && (
              <Badge variant="secondary" className="text-[11px] font-normal">
                {CHARACTER_IMAGE_KIND_LABELS[image.kind]}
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
          <div className="relative flex max-h-[75vh] items-center justify-center overflow-hidden rounded-lg bg-muted/40">
            {canNavigate && (
              <Button
                type="button"
                variant="secondary"
                size="icon-sm"
                aria-label="上一张定妆照"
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
              className="max-h-[75vh] max-w-full object-contain"
            />
            {canNavigate && (
              <Button
                type="button"
                variant="secondary"
                size="icon-sm"
                aria-label="下一张定妆照"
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

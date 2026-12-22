import { Check, Copy, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { StoryboardPreviewImage } from "./StoryboardCharacterBar";

interface StoryboardImagePreviewDialogProps {
  image: StoryboardPreviewImage | null;
  copying: boolean;
  copied: boolean;
  onClose: () => void;
  onCopy: (url: string) => void;
}

export function StoryboardImagePreviewDialog({
  image,
  copying,
  copied,
  onClose,
  onCopy,
}: StoryboardImagePreviewDialogProps) {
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
            <div className="flex items-center gap-2">
              <span>{image?.title}</span>
              {image?.subtitle && (
                <Badge variant="secondary" className="text-[11px] font-normal">
                  {image.subtitle}
                </Badge>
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
          <div className="flex max-h-[75vh] items-center justify-center overflow-hidden rounded-lg bg-muted/40">
            <img
              src={image.url}
              alt={image.title}
              className="max-h-[75vh] max-w-full object-contain"
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

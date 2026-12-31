import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight, Image as ImageIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useHotkeys } from "@/hooks/useHotkeys";
import { extractFirstImageFileFromClipboard } from "@/lib/characterSheet";
import { cn } from "@/lib/utils";

export interface LightboxImageItem {
  key: string;
  url?: string;
  title: string;
  badge: string;
  thumbLabel?: string;
}

interface ImageLightboxDialogProps {
  items: LightboxImageItem[];
  index: number | null;
  onIndexChange: (nextIndex: number | null) => void;
  /** Optional toolbar rendered below the main image for the active item. */
  renderActions?: (item: LightboxImageItem, index: number) => ReactNode;
  /** Optional custom empty state when the active item has no image URL yet. */
  renderEmpty?: (item: LightboxImageItem, index: number) => ReactNode;
  /** Optional Cmd/Ctrl+V paste handler while the dialog is open. */
  onPasteImage?: (file: File, item: LightboxImageItem, index: number) => void;
}

export function ImageLightboxDialog({
  items,
  index,
  onIndexChange,
  renderActions,
  renderEmpty,
  onPasteImage,
}: ImageLightboxDialogProps) {
  const open = index !== null && items.length > 0;
  const safeIndex =
    index !== null && items.length > 0
      ? Math.min(Math.max(0, index), items.length - 1)
      : 0;
  const current = open ? items[safeIndex] : null;
  const hasMultiple = items.length > 1;

  const goPrev = () => {
    if (!hasMultiple) return;
    onIndexChange((safeIndex - 1 + items.length) % items.length);
  };

  const goNext = () => {
    if (!hasMultiple) return;
    onIndexChange((safeIndex + 1) % items.length);
  };

  useHotkeys(
    [
      {
        key: "ArrowLeft",
        noModifiers: true,
        preventDefault: true,
        handler: goPrev,
      },
      {
        key: "ArrowRight",
        noModifiers: true,
        preventDefault: true,
        handler: goNext,
      },
    ],
    { scope: "dialog", enabled: open && hasMultiple }
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onIndexChange(null);
      }}
    >
      <DialogContent
        className="sm:max-w-3xl"
        onPaste={(e) => {
          if (!onPasteImage || !current) return;
          const file = extractFirstImageFileFromClipboard(e.clipboardData);
          if (!file) return;
          e.preventDefault();
          onPasteImage(file, current, safeIndex);
        }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center justify-between gap-2 pr-7 text-sm">
            <div className="flex min-w-0 items-center gap-2">
              {current && (
                <Badge
                  variant="secondary"
                  className="shrink-0 text-[11px] font-normal"
                >
                  {current.badge}
                </Badge>
              )}
              <span className="truncate">{current?.title}</span>
            </div>
            {hasMultiple && (
              <span className="shrink-0 font-mono text-xs font-normal text-muted-foreground">
                {safeIndex + 1} / {items.length}
              </span>
            )}
          </DialogTitle>
        </DialogHeader>

        {current && (
          <div className="space-y-3">
            <div className="relative flex max-h-[64vh] min-h-[260px] items-center justify-center overflow-hidden rounded-xl bg-muted/40">
              {current.url ? (
                <img
                  src={current.url}
                  alt={current.title}
                  className="max-h-[64vh] max-w-full object-contain"
                />
              ) : renderEmpty ? (
                renderEmpty(current, safeIndex)
              ) : (
                <div className="flex flex-col items-center gap-1.5 text-muted-foreground">
                  <ImageIcon className="size-6 opacity-60" />
                  <span className="text-xs">暂无图片</span>
                </div>
              )}

              {hasMultiple && (
                <>
                  <button
                    type="button"
                    onClick={goPrev}
                    title="上一张 (←)"
                    aria-label="上一张"
                    className="absolute left-2.5 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-full border bg-background/85 text-foreground shadow-sm backdrop-blur-xs transition-colors hover:bg-background"
                  >
                    <ChevronLeft className="size-4" />
                  </button>
                  <button
                    type="button"
                    onClick={goNext}
                    title="下一张 (→)"
                    aria-label="下一张"
                    className="absolute right-2.5 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-full border bg-background/85 text-foreground shadow-sm backdrop-blur-xs transition-colors hover:bg-background"
                  >
                    <ChevronRight className="size-4" />
                  </button>
                </>
              )}
            </div>

            {renderActions && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                {renderActions(current, safeIndex)}
              </div>
            )}

            {hasMultiple && (
              <div className="flex items-center justify-center gap-2 overflow-x-auto px-1 py-1.5">
                {items.map((item, idx) => {
                  const active = idx === safeIndex;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => onIndexChange(idx)}
                      title={`${item.badge} · ${item.title}`}
                      className={cn(
                        "group relative size-13 shrink-0 overflow-hidden rounded-lg bg-muted/60 transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                        active
                          ? "scale-105 opacity-100 shadow-sm ring-2 ring-primary ring-offset-2 ring-offset-background"
                          : "opacity-60 ring-1 ring-border hover:scale-[1.03] hover:opacity-95"
                      )}
                    >
                      {item.url ? (
                        <img
                          src={item.url}
                          alt={item.title}
                          className="size-full object-cover"
                        />
                      ) : (
                        <div className="flex size-full flex-col items-center justify-center gap-0.5 border border-dashed border-border text-muted-foreground/70">
                          <ImageIcon className="size-3.5" />
                        </div>
                      )}
                      {item.thumbLabel && (
                        <span
                          className={cn(
                            "pointer-events-none absolute inset-x-0 bottom-0 truncate px-1 py-0.5 text-center text-[10px] leading-tight",
                            item.url
                              ? "bg-gradient-to-t from-black/75 via-black/45 to-transparent pt-2 font-medium text-white"
                              : "text-muted-foreground"
                          )}
                        >
                          {item.thumbLabel}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

import type { CSSProperties } from "react";
import { Image as ImageIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface StackDeckItem {
  key: string;
  pillLabel: string;
  title: string;
  url?: string;
  empty?: boolean;
}

export interface ImageStackDeckProps<T extends StackDeckItem> {
  items: T[];
  activeIndex: number;
  onActiveIndexChange: (index: number) => void;
  onOpenLightbox: (index: number) => void;
  /** Quiet label shown below the stack (e.g. "关键帧"). */
  label: string;
  /** Maximum number of cards rendered in the stack before showing "+N" (default: 3). */
  maxVisible?: number;
  /** Sizing classes for the pure-image card frame. */
  cardClassName?: string;
  /** Optional inline aspectRatio style for the card frame. */
  cardStyle?: CSSProperties;
  /** Fallback text inside an empty card. */
  emptyText?: string;
}

const BACK_LAYER_STYLES = [
  "z-20 origin-[50%_75%] translate-x-2.5 translate-y-0.5 rotate-[4.5deg] scale-[0.96] shadow-md group-hover/deck:translate-x-3.5 group-hover/deck:rotate-[6.5deg]",
  "z-10 origin-[50%_75%] translate-x-5 translate-y-1 rotate-[9deg] scale-[0.92] shadow-sm group-hover/deck:translate-x-7 group-hover/deck:rotate-[12deg]",
] as const;

/**
 * WeChat / Grok-style pure-image photo stack: renders up to `maxVisible` (default 3)
 * crisply separated rounded photos fanning progressively to the right, with a "+N"
 * overflow indicator when more items exist. Clicking opens the lightbox viewer.
 */
export function ImageStackDeck<T extends StackDeckItem>({
  items,
  activeIndex,
  onOpenLightbox,
  label,
  maxVisible = 3,
  cardClassName = "h-52 w-36",
  cardStyle,
  emptyText = "点击上传",
}: ImageStackDeckProps<T>) {
  if (items.length === 0) return null;

  const safeIndex = Math.min(Math.max(0, activeIndex), items.length - 1);
  const current = items[safeIndex];
  const clampedMax = Math.max(1, Math.min(maxVisible, 3));
  const visibleCount = Math.min(items.length, clampedMax);
  const overflowCount = Math.max(0, items.length - visibleCount);

  const backCards: Array<{
    item: T;
    index: number;
    depth: number;
    isOverflow: boolean;
  }> = [];
  for (let depth = visibleCount - 1; depth >= 1; depth--) {
    const idx = (safeIndex + depth) % items.length;
    backCards.push({
      item: items[idx],
      index: idx,
      depth,
      isOverflow: overflowCount > 0 && depth === visibleCount - 1,
    });
  }

  return (
    <div className="flex flex-col items-center gap-2">
      <div
        className={cn(
          "group/deck relative select-none py-1",
          visibleCount === 2 && "pr-3",
          visibleCount >= 3 && "pr-6"
        )}
      >
        <div className={cn("relative", cardClassName)} style={cardStyle}>
          {backCards.map(({ item, index, depth, isOverflow }) => (
            <button
              key={item.key}
              type="button"
              tabIndex={-1}
              title={
                isOverflow
                  ? `还有 ${overflowCount} 张，点击查看全部`
                  : `点击查看 · ${item.title}`
              }
              aria-label={
                isOverflow
                  ? `还有 ${overflowCount} 张，查看全部`
                  : `查看 ${item.pillLabel}`
              }
              onClick={() => onOpenLightbox(index)}
              className={cn(
                "absolute inset-0 overflow-hidden rounded-xl border-2 border-background bg-muted/70 ring-1 ring-black/10 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] dark:ring-white/15",
                BACK_LAYER_STYLES[depth - 1]
              )}
            >
              {item.url ? (
                <img
                  src={item.url}
                  alt=""
                  aria-hidden="true"
                  className={cn(
                    "size-full object-cover",
                    isOverflow && "brightness-75"
                  )}
                />
              ) : (
                <div className="flex size-full items-center justify-center bg-muted/80 text-muted-foreground/50">
                  <ImageIcon className="size-5" />
                </div>
              )}

              {isOverflow && (
                <span className="pointer-events-none absolute right-1.5 top-2 rounded-full bg-black/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white backdrop-blur-xs">
                  +{overflowCount}
                </span>
              )}
            </button>
          ))}

          <button
            type="button"
            title={`点击查看大图 · ${current.title}`}
            onClick={() => onOpenLightbox(safeIndex)}
            className="relative z-30 block size-full overflow-hidden rounded-xl border-2 border-background bg-muted/60 shadow-md ring-1 ring-black/10 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary group-hover/deck:-translate-y-0.5 dark:ring-white/15"
          >
            {current.url ? (
              <img
                src={current.url}
                alt={current.title}
                className="size-full object-cover"
              />
            ) : (
              <div className="flex size-full flex-col items-center justify-center gap-1.5 bg-muted/60 px-3 text-center text-muted-foreground">
                <ImageIcon className="size-5 opacity-60" />
                <span className="text-[11px]">{emptyText}</span>
              </div>
            )}
          </button>
        </div>
      </div>

      <span className="text-[11px] text-muted-foreground">
        {label}
        {items.length > 1 ? ` · ${items.length}` : ""}
      </span>
    </div>
  );
}

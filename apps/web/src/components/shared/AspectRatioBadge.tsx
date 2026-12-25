import {
  describeAspectRatio,
  isAspectRatioMismatch,
} from "@storyloom/shared";
import { cn } from "@/lib/utils";

export interface DimensionsLike {
  width: number;
  height: number;
}

/**
 * Mini rectangle icon whose proportions reflect the given width/height ratio.
 */
export function AspectRatioIcon({
  width,
  height,
  className,
}: {
  width: number;
  height: number;
  className?: string;
}) {
  const ratio = width > 0 && height > 0 ? width / height : 16 / 9;
  const maxSpan = 11;
  const minSpan = 5.5;
  let rectW: number;
  let rectH: number;
  if (ratio >= 1) {
    rectW = maxSpan;
    rectH = Math.max(minSpan, Math.min(maxSpan, maxSpan / ratio));
  } else {
    rectH = maxSpan;
    rectW = Math.max(minSpan, Math.min(maxSpan, maxSpan * ratio));
  }
  const x = (14 - rectW) / 2;
  const y = (14 - rectH) / 2;

  return (
    <svg
      viewBox="0 0 14 14"
      fill="none"
      aria-hidden="true"
      className={cn("size-3.5 shrink-0", className)}
    >
      <rect
        x={x}
        y={y}
        width={rectW}
        height={rectH}
        rx={1.5}
        stroke="currentColor"
        strokeWidth={1.35}
      />
    </svg>
  );
}

interface AspectRatioBadgeProps {
  /** Actual natural dimensions of the loaded image/video (if available). */
  actual?: DimensionsLike | null;
  /** Target episode/project dimensions for comparison and empty-state fallback. */
  target?: DimensionsLike | null;
  /** Also display pixel dimensions (e.g. "544×960"), useful in inspector panels. */
  showDimensions?: boolean;
  className?: string;
}

export function AspectRatioBadge({
  actual,
  target,
  showDimensions = false,
  className,
}: AspectRatioBadgeProps) {
  const hasActual = Boolean(actual && actual.width > 0 && actual.height > 0);
  const displayDims = hasActual ? actual! : target;
  const info = describeAspectRatio(displayDims?.width, displayDims?.height);
  const targetInfo = target
    ? describeAspectRatio(target.width, target.height)
    : null;
  const mismatch =
    hasActual && target
      ? isAspectRatioMismatch(
          actual!.width,
          actual!.height,
          target.width,
          target.height
        )
      : false;

  const title = hasActual
    ? mismatch && targetInfo
      ? `实际比例 ${info.label} (${Math.round(actual!.width)}×${Math.round(actual!.height)})，与当前目标画幅 ${targetInfo.label} (${Math.round(target!.width)}×${Math.round(target!.height)}) 不一致`
      : `实际比例 ${info.label} (${Math.round(actual!.width)}×${Math.round(actual!.height)})`
    : `目标画幅 ${info.label} (${Math.round(info.width)}×${Math.round(info.height)})`;

  return (
    <span
      title={title}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 font-mono text-[10px] leading-none tabular-nums",
        mismatch
          ? "rounded bg-amber-500/15 px-1.5 py-0.5 font-medium text-amber-700 dark:text-amber-400"
          : "text-muted-foreground",
        className
      )}
    >
      <AspectRatioIcon width={info.width} height={info.height} />
      <span>{info.label}</span>
      {showDimensions && (
        <span className="opacity-75">
          {Math.round(info.width)}×{Math.round(info.height)}
        </span>
      )}
    </span>
  );
}

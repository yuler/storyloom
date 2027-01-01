import { useEffect, useRef } from "react";
import {
  getActiveGenerations,
  hasNewVersionToReview,
  type GenerationView,
  type Scene,
  type Shot,
  type ShotReviewStatus,
} from "@storyloom/shared";
import { Film, SkipForward, Sparkles } from "lucide-react";
import {
  REVIEW_STATUS_STYLES,
  ShotReviewBadge,
} from "@/components/shared/ShotReviewBadge";
import { useHorizontalWheel } from "@/hooks/useHorizontalWheel";
import { labelGenerations } from "@/lib/generations";
import { cn } from "@/lib/utils";

export type PolishFilter =
  | "all"
  | "unreviewed"
  | "needs_rerun"
  | "pending"
  | "ok"
  | "new_version";

interface PolishShotListProps {
  shots: Shot[];
  scenes?: Scene[];
  showSceneDividers?: boolean;
  selectedShotId: string | null;
  filter: PolishFilter;
  fps: number;
  defaultLength: number;
  generationsByShotId: Map<string, GenerationView[]>;
  posterByShotId: Map<string, string>;
  onFilterChange: (next: PolishFilter) => void;
  onSelectShot: (shotId: string) => void;
  onJumpNextPending?: () => void;
  hasPendingToReview?: boolean;
}

export function matchesPolishFilter(
  shot: Shot,
  filter: PolishFilter,
  gens: GenerationView[] | undefined
): boolean {
  const status: ShotReviewStatus = shot.reviewStatus ?? "unreviewed";
  switch (filter) {
    case "all":
      return true;
    case "new_version":
      return hasNewVersionToReview(shot, gens);
    default:
      return status === filter;
  }
}

export function PolishShotList({
  shots,
  scenes,
  showSceneDividers = false,
  selectedShotId,
  filter,
  fps,
  defaultLength,
  generationsByShotId,
  posterByShotId,
  onFilterChange,
  onSelectShot,
  onJumpNextPending,
  hasPendingToReview = false,
}: PolishShotListProps) {
  const trackWheelRef = useHorizontalWheel<HTMLDivElement>();
  const itemRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  useEffect(() => {
    if (!selectedShotId) return;
    const el = itemRefs.current.get(selectedShotId);
    if (el) {
      el.scrollIntoView({
        behavior: "smooth",
        inline: "center",
        block: "nearest",
      });
    }
  }, [selectedShotId, filter]);

  const counts: Record<PolishFilter, number> = {
    all: shots.length,
    unreviewed: 0,
    needs_rerun: 0,
    pending: 0,
    ok: 0,
    new_version: 0,
  };

  for (const s of shots) {
    const gens = generationsByShotId.get(s.id);
    const st: ShotReviewStatus = s.reviewStatus ?? "unreviewed";
    counts[st] += 1;
    if (hasNewVersionToReview(s, gens)) counts.new_version += 1;
  }

  const visibleShots = shots.filter((s) =>
    matchesPolishFilter(s, filter, generationsByShotId.get(s.id))
  );
  const sceneById = new Map((scenes ?? []).map((sc) => [sc.id, sc]));
  const okPct = shots.length > 0 ? Math.round((counts.ok / shots.length) * 100) : 0;

  const filterPills: Array<{ key: PolishFilter; label: string; accent?: string }> = [
    { key: "all", label: "全部" },
    { key: "unreviewed", label: "未审" },
    { key: "needs_rerun", label: "待重跑", accent: "text-rose-600 dark:text-rose-400" },
    { key: "new_version", label: "有新版", accent: "text-sky-600 dark:text-sky-400" },
    { key: "pending", label: "待定", accent: "text-amber-600 dark:text-amber-400" },
    { key: "ok", label: "OK", accent: "text-emerald-600 dark:text-emerald-400" },
  ];

  return (
    <section
      aria-label="审片时间线"
      className="flex shrink-0 flex-col border-t bg-card/85"
    >
      {/* Timeline toolbar: progress + status filter + shortcut hints */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b px-3 py-1">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-[11px]">
            <span className="font-medium text-foreground">审片时间线</span>
            <div className="h-1.5 w-16 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                style={{ width: `${okPct}%` }}
              />
            </div>
            <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
              {counts.ok}/{shots.length} OK
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {filterPills.map((pill) => {
              const active = filter === pill.key;
              const count = counts[pill.key];
              return (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => onFilterChange(pill.key)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground"
                  )}
                >
                  <span className={!active ? pill.accent : undefined}>
                    {pill.label}
                  </span>
                  <span
                    className={cn(
                      "font-mono text-[9px] tabular-nums",
                      active
                        ? "text-primary-foreground/85"
                        : "text-muted-foreground"
                    )}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {onJumpNextPending && hasPendingToReview && (
            <button
              type="button"
              onClick={onJumpNextPending}
              title="跳到下一个未审 / 有新版 / 待重跑的镜头"
              className="inline-flex items-center gap-1 rounded border border-primary/35 bg-primary/8 px-1.5 py-0.5 text-[10px] font-medium text-primary transition-colors hover:bg-primary/15"
            >
              <SkipForward className="size-2.5" />
              <span>下一待审</span>
            </button>
          )}
          <span className="hidden text-[10px] text-muted-foreground xl:inline">
            ← / → 切镜跳过 · Space 播/停 · 1 OK · 2 待重跑 · 3 待定
          </span>
        </div>
      </div>

      {/* Horizontal filmstrip track */}
      <div
        ref={trackWheelRef}
        className="flex items-stretch gap-1.5 overflow-x-auto px-3 py-1.5"
      >
        {visibleShots.length === 0 ? (
          <div className="flex h-16 w-full items-center justify-center text-xs text-muted-foreground">
            当前筛选下没有镜头
          </div>
        ) : (
          visibleShots.map((shot, visIdx) => {
            const prevShot = visIdx > 0 ? visibleShots[visIdx - 1] : null;
            const shotScene = shot.sceneId ? sceneById.get(shot.sceneId) : undefined;
            const showDivider =
              showSceneDividers &&
              Boolean(shotScene) &&
              shot.sceneId !== prevShot?.sceneId;
            const gens = generationsByShotId.get(shot.id);
            const activeGens = getActiveGenerations(gens);
            const labeled = labelGenerations(gens);
            const latestDone = [...activeGens]
              .reverse()
              .find((g) => g.status === "done" && g.assetUrl);
            const latestLabel = latestDone
              ? labeled.find((v) => v.id === latestDone.id)?.label
              : undefined;
            const inQueue = gens?.some(
              (g) => g.status === "queued" || g.status === "running"
            );
            const isNew = hasNewVersionToReview(shot, gens);
            const isSelected = shot.id === selectedShotId;
            const orderIdx = shots.findIndex((s) => s.id === shot.id) + 1;
            const status: ShotReviewStatus = shot.reviewStatus ?? "unreviewed";
            const statusDot = REVIEW_STATUS_STYLES[status].dot;
            const posterUrl = posterByShotId.get(shot.id);
            const frames = shot.length ?? defaultLength;
            const secLabel =
              frames > 0 && fps > 0
                ? `${String(Math.round(frames / fps)).padStart(2, "0")}s`
                : null;
            const tooltip = [
              shotScene && showSceneDividers ? shotScene.title : null,
              `#${String(orderIdx).padStart(2, "0")} ${shot.name}`,
              shot.reviewNote?.trim() ? `备注：${shot.reviewNote.trim()}` : null,
              latestDone ? `${activeGens.length} 个可用版本` : "尚未出片",
            ]
              .filter(Boolean)
              .join("\n");

            return (
              <div key={shot.id} className="flex shrink-0 items-stretch gap-1.5">
                {showDivider && shotScene && (
                  <div
                    title={shotScene.title}
                    className={cn(
                      "flex shrink-0 flex-col items-center justify-center rounded-md border border-border/70 bg-muted/50 px-1.5 py-1 text-center",
                      visIdx > 0 && "ml-1"
                    )}
                  >
                    <span className="max-w-[68px] text-[10px] leading-tight font-medium text-muted-foreground line-clamp-3">
                      {shotScene.title}
                    </span>
                  </div>
                )}
                <button
                  ref={(el) => {
                    if (el) itemRefs.current.set(shot.id, el);
                    else itemRefs.current.delete(shot.id);
                  }}
                  type="button"
                  title={tooltip}
                  onClick={() => onSelectShot(shot.id)}
                  className={cn(
                    "group relative flex w-28 shrink-0 flex-col overflow-hidden rounded-md border bg-background text-left transition-all",
                    isSelected
                      ? "border-primary ring-2 ring-primary/40 shadow-xs"
                      : "border-border hover:border-primary/50"
                  )}
                >
                {/* Color-coded NLE status strip */}
                <div className={cn("h-0.5 w-full shrink-0", statusDot)} />

                {/* Compact horizontal clip thumbnail */}
                <div className="relative h-14 w-full overflow-hidden bg-zinc-950">
                  {posterUrl ? (
                    <img
                      src={posterUrl}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      draggable={false}
                      className="size-full object-cover opacity-90 transition-opacity group-hover:opacity-100"
                    />
                  ) : latestDone?.assetUrl ? (
                    <video
                      src={latestDone.assetUrl}
                      preload="metadata"
                      muted
                      playsInline
                      className="pointer-events-none size-full object-cover opacity-90"
                    />
                  ) : (
                    <div className="flex size-full items-center justify-center text-zinc-500">
                      <Film className="size-4 opacity-50" />
                    </div>
                  )}

                  <span className="absolute top-0.5 left-0.5 rounded bg-black/65 px-1 py-px font-mono text-[9px] font-medium text-white tabular-nums">
                    #{String(orderIdx).padStart(2, "0")}
                  </span>

                  <div className="absolute top-0.5 right-0.5 flex items-center gap-0.5">
                    {isNew && (
                      <span
                        title="有新版本待复审"
                        className="inline-flex items-center rounded bg-sky-600/90 px-1 py-px text-[8px] font-medium text-white"
                      >
                        <Sparkles className="size-2" />
                      </span>
                    )}
                    {inQueue && (
                      <span className="rounded bg-blue-600/90 px-1 py-px text-[8px] font-medium text-white">
                        队列
                      </span>
                    )}
                    {latestLabel && (
                      <span className="rounded bg-black/65 px-1 py-px font-mono text-[8px] text-white">
                        {latestLabel}
                      </span>
                    )}
                  </div>

                  {secLabel && (
                    <span className="absolute right-0.5 bottom-0.5 rounded bg-black/65 px-1 py-px font-mono text-[8px] text-white/90 tabular-nums">
                      {secLabel}
                    </span>
                  )}
                </div>

                {/* Single-line metadata footer */}
                <div className="flex items-center justify-between gap-1 px-1.5 py-1">
                  <span className="min-w-0 flex-1 truncate text-[10px] font-medium text-foreground">
                    {shot.name}
                  </span>
                  <ShotReviewBadge status={status} compact />
                </div>
              </button>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}

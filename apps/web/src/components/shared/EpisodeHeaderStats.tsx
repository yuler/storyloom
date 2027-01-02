import {
  isGenerationDiscarded,
  type GenerationView,
  type Shot,
} from "@storyloom/shared";
import type { Edge } from "@xyflow/react";
import { isExcludedAutoHandoffSlot } from "@/lib/autoHandoff";
import type { StoryFlowNode } from "@/types/canvas";

export interface EpisodeHeaderStatsSnapshot {
  shotCount: number;
  durationSec: number;
  keyframeReadyCount: number;
  keyframeTotalCount: number;
  autoHandoffCount?: number;
  videoDoneCount: number;
}

export interface EpisodeHeaderStatsValue {
  /** Stats for the currently displayed scope (active scene or full episode). */
  current: EpisodeHeaderStatsSnapshot;
  /** Optional full-episode stats shown in tooltip when viewing a single scene. */
  total?: EpisodeHeaderStatsSnapshot;
  /** Optional label for the current scope (e.g. "本场"). */
  scopeLabel?: string;
}

export interface CanvasGraphLike {
  nodes: ReadonlyArray<StoryFlowNode>;
  edges: ReadonlyArray<Pick<Edge, "source" | "target" | "data">>;
}

/** Format duration in seconds into concise Chinese text: 45秒 / 1分22秒 / 2分. */
export function formatCompactDuration(totalSec: number): string {
  const sec = Math.max(0, Math.round(totalSec));
  if (sec < 60) return `${sec}秒`;
  const minutes = Math.floor(sec / 60);
  const rem = sec % 60;
  return rem === 0 ? `${minutes}分` : `${minutes}分${rem}秒`;
}

/** Compute shot count, estimated duration, keyframe readiness, and rendered video count. */
export function computeEpisodeHeaderStats(params: {
  shots: ReadonlyArray<Shot>;
  canvases: ReadonlyArray<CanvasGraphLike>;
  generationsByShotId: ReadonlyMap<string, GenerationView[]>;
  defaultFps: number;
  defaultLength: number;
}): EpisodeHeaderStatsSnapshot {
  const { shots, canvases, generationsByShotId, defaultFps, defaultLength } =
    params;
  const fps = defaultFps > 0 ? defaultFps : 24;
  const shotById = new Map(shots.map((s) => [s.id, s]));

  let totalFrames = 0;
  let videoDoneCount = 0;
  for (const shot of shots) {
    totalFrames += shot.length ?? defaultLength;
    const gens = generationsByShotId.get(shot.id);
    if (gens?.some((g) => g.status === "done" && !isGenerationDiscarded(g))) {
      videoDoneCount += 1;
    }
  }

  // Count keyframe slots wired into scoped shots across the provided canvases.
  const wiredShotIds = new Set<string>();
  let keyframeTotalCount = 0;
  let keyframeReadyCount = 0;
  let autoHandoffCount = 0;

  for (const canvas of canvases) {
    const nodeById = new Map(canvas.nodes.map((n) => [n.id, n]));
    const shotNodeToShotId = new Map<string, string>();
    for (const node of canvas.nodes) {
      if (node.type === "shot" && shotById.has(node.data.shotId)) {
        shotNodeToShotId.set(node.id, node.data.shotId);
      }
    }
    if (shotNodeToShotId.size === 0) continue;

    const seenEdgePairs = new Set<string>();
    for (const edge of canvas.edges) {
      const targetShotId = shotNodeToShotId.get(edge.target);
      if (!targetShotId) continue;
      const src = nodeById.get(edge.source);
      if (!src || src.type !== "image") continue;
      const pairKey = `${edge.source}->${edge.target}`;
      if (seenEdgePairs.has(pairKey)) continue;
      seenEdgePairs.add(pairKey);

      wiredShotIds.add(targetShotId);
      const targetShot = shotById.get(targetShotId);
      if (
        isExcludedAutoHandoffSlot({
          sourceNode: src,
          edgeData: edge.data as Record<string, unknown> | undefined,
          targetShot,
        })
      ) {
        autoHandoffCount += 1;
        continue;
      }

      keyframeTotalCount += 1;
      if (src.data.assetUrl || src.data.assetId) {
        keyframeReadyCount += 1;
      }
    }
  }

  // Fallback for i2v shots that don't have wired canvas image nodes yet.
  for (const shot of shots) {
    if (wiredShotIds.has(shot.id)) continue;
    if (shot.mode !== "i2v") continue;
    if (shot.continueFromPrev) {
      autoHandoffCount += 1;
      const nonFirstCount = (shot.keyframePrompts ?? []).filter(
        (kf) => kf.role !== "first"
      ).length;
      keyframeTotalCount += nonFirstCount;
      continue;
    }
    const plannedCount =
      shot.keyframePrompts && shot.keyframePrompts.length > 0
        ? shot.keyframePrompts.length
        : 1;
    keyframeTotalCount += plannedCount;
  }

  const rawSec = totalFrames / fps;
  const durationSec = rawSec > 0 ? Math.max(1, Math.round(rawSec)) : 0;

  return {
    shotCount: shots.length,
    durationSec,
    keyframeReadyCount,
    keyframeTotalCount,
    ...(autoHandoffCount > 0 ? { autoHandoffCount } : {}),
    videoDoneCount,
  };
}

function formatSummaryLine(
  prefix: string | undefined,
  s: EpisodeHeaderStatsSnapshot
): string {
  const parts = [`${s.shotCount} 镜`, formatCompactDuration(s.durationSec)];
  const handoff = s.autoHandoffCount ?? 0;
  if (s.keyframeTotalCount > 0) {
    parts.push(
      handoff > 0
        ? `关键帧 ${s.keyframeReadyCount}/${s.keyframeTotalCount}（另含 ${handoff} 个自动接力首帧）`
        : `关键帧 ${s.keyframeReadyCount}/${s.keyframeTotalCount}`
    );
  } else if (handoff > 0) {
    parts.push(`自动接力首帧 ${handoff}`);
  }
  parts.push(`视频 ${s.videoDoneCount}/${s.shotCount}`);
  const body = parts.join(" · ");
  return prefix ? `${prefix}：${body}` : body;
}

export function buildEpisodeHeaderStatsTooltip(
  stats: EpisodeHeaderStatsValue
): string {
  const lines = [formatSummaryLine(stats.scopeLabel, stats.current)];
  if (stats.total) {
    lines.push(formatSummaryLine("全集", stats.total));
  }
  return lines.join("\n");
}

interface EpisodeHeaderStatsProps {
  stats?: EpisodeHeaderStatsValue | null;
}

export function EpisodeHeaderStats({ stats }: EpisodeHeaderStatsProps) {
  if (!stats || stats.current.shotCount === 0) return null;
  const { current } = stats;
  const tooltip = buildEpisodeHeaderStatsTooltip(stats);

  return (
    <div
      title={tooltip}
      aria-label={tooltip}
      className="hidden shrink-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums @[640px]:flex"
    >
      <span>{current.shotCount} 镜</span>
      <span aria-hidden="true" className="text-muted-foreground/50">
        ·
      </span>
      <span>{formatCompactDuration(current.durationSec)}</span>
      {current.keyframeTotalCount > 0 && (
        <>
          <span
            aria-hidden="true"
            className="hidden text-muted-foreground/50 @[820px]:inline"
          >
            ·
          </span>
          <span className="hidden @[820px]:inline">
            关键帧 {current.keyframeReadyCount}/{current.keyframeTotalCount}
          </span>
        </>
      )}
      <span
        aria-hidden="true"
        className="hidden text-muted-foreground/50 @[920px]:inline"
      >
        ·
      </span>
      <span className="hidden @[920px]:inline">
        视频 {current.videoDoneCount}/{current.shotCount}
      </span>
    </div>
  );
}

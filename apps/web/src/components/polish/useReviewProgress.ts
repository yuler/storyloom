import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  hasNewVersionToReview,
  readImageEdgeAnchor,
  type GenerationView,
  type Shot,
} from "@storyloom/shared";
import type { Edge } from "@xyflow/react";
import { useSearchParams } from "react-router";
import type { EpisodeDetail } from "@/lib/api";
import type { StoryFlowNode } from "@/types/canvas";
import { matchesPolishFilter, type PolishFilter } from "./PolishShotList";

const VALID_POLISH_FILTERS = new Set<PolishFilter>([
  "all",
  "unreviewed",
  "needs_rerun",
  "pending",
  "ok",
  "new_version",
]);

function reviewProgressKey(episodeId: string): string {
  return `storyloom:reviewLastShot:${episodeId}`;
}

export function useReviewProgress({
  episode,
  nodes,
  edges,
  generationsByShotId,
}: {
  episode: EpisodeDetail;
  nodes: StoryFlowNode[];
  edges: Edge[];
  generationsByShotId: Map<string, GenerationView[]>;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialFilterParam = searchParams.get("filter") as PolishFilter | null;
  const [filter, setFilterState] = useState<PolishFilter>(() =>
    initialFilterParam && VALID_POLISH_FILTERS.has(initialFilterParam)
      ? initialFilterParam
      : "all"
  );
  const [selectedShotId, setSelectedShotIdState] = useState<string | null>(null);
  const initializedEpisodeRef = useRef<string | null>(null);

  const orderedShots = useMemo<Shot[]>(() => {
    const sorted = [...episode.shots].sort(
      (a, b) =>
        (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
        a.createdAt.localeCompare(b.createdAt)
    );
    const sbShots = episode.storyboard?.shots;
    if (!sbShots || sbShots.length === 0) return sorted;

    const byId = new Map(sorted.map((s) => [s.id, s]));
    const ordered: Shot[] = [];
    const seen = new Set<string>();
    for (const sb of [...sbShots].sort((a, b) => a.order - b.order)) {
      if (sb.syncedShotId) {
        const row = byId.get(sb.syncedShotId);
        if (row && !seen.has(row.id)) {
          ordered.push(row);
          seen.add(row.id);
        }
      }
    }
    for (const row of sorted) {
      if (!seen.has(row.id)) ordered.push(row);
    }
    return ordered;
  }, [episode.shots, episode.storyboard]);

  const visibleShots = useMemo(
    () =>
      orderedShots.filter((s) =>
        matchesPolishFilter(s, filter, generationsByShotId.get(s.id))
      ),
    [orderedShots, filter, generationsByShotId]
  );

  const syncUrlParams = useCallback(
    (nextShotId: string | null, nextFilter: PolishFilter) => {
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev);
          if (nextShotId) params.set("shot", nextShotId);
          else params.delete("shot");
          if (nextFilter !== "all") params.set("filter", nextFilter);
          else params.delete("filter");
          return params;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  const setSelectedShotId = useCallback(
    (nextId: string | null) => {
      setSelectedShotIdState(nextId);
      if (nextId) {
        try {
          localStorage.setItem(reviewProgressKey(episode.id), nextId);
        } catch {
          // Ignore storage quota errors
        }
      }
      syncUrlParams(nextId, filter);
    },
    [episode.id, filter, syncUrlParams]
  );

  const setFilter = useCallback(
    (next: PolishFilter) => {
      setFilterState(next);
      syncUrlParams(selectedShotId, next);
    },
    [selectedShotId, syncUrlParams]
  );

  useEffect(() => {
    if (orderedShots.length === 0) {
      setSelectedShotIdState(null);
      return;
    }
    const validIds = new Set(orderedShots.map((s) => s.id));
    if (initializedEpisodeRef.current === episode.id) {
      if (selectedShotId && validIds.has(selectedShotId)) return;
      setSelectedShotId(visibleShots[0]?.id ?? orderedShots[0]?.id ?? null);
      return;
    }
    initializedEpisodeRef.current = episode.id;

    const urlShot = searchParams.get("shot");
    let savedShot: string | null = null;
    try {
      savedShot = localStorage.getItem(reviewProgressKey(episode.id));
    } catch {
      savedShot = null;
    }
    const firstAttention = orderedShots.find(
      (s) =>
        (s.reviewStatus ?? "unreviewed") !== "ok" ||
        hasNewVersionToReview(s, generationsByShotId.get(s.id))
    );

    const initial =
      (urlShot && validIds.has(urlShot) ? urlShot : null) ??
      (savedShot && validIds.has(savedShot) ? savedShot : null) ??
      firstAttention?.id ??
      orderedShots[0].id;

    setSelectedShotIdState(initial);
    try {
      localStorage.setItem(reviewProgressKey(episode.id), initial);
    } catch {
      // Ignore storage errors
    }
    if (urlShot !== initial) {
      syncUrlParams(initial, filter);
    }
  }, [
    episode.id,
    orderedShots,
    visibleShots,
    selectedShotId,
    searchParams,
    generationsByShotId,
    filter,
    setSelectedShotId,
    syncUrlParams,
  ]);

  const { activeVersionByShotId, posterByShotId, shotNodeIdByShotId } = useMemo(() => {
    const nodeById = new Map(nodes.map((n) => [n.id, n]));
    const shotNodeToShotId = new Map<string, string>();
    const shotIdToNodeId = new Map<string, string>();
    const videoNodeActive = new Map<string, string>();

    for (const node of nodes) {
      if (node.type === "shot" && typeof node.data?.shotId === "string") {
        shotNodeToShotId.set(node.id, node.data.shotId);
        shotIdToNodeId.set(node.data.shotId, node.id);
      } else if (
        node.type === "video" &&
        typeof node.data?.activeVersionId === "string"
      ) {
        videoNodeActive.set(node.id, node.data.activeVersionId);
      }
    }

    const activeMap = new Map<string, string>();
    const posterMap = new Map<string, string>();
    const fallbackPosterMap = new Map<string, string>();

    for (const edge of edges) {
      const srcShotId = shotNodeToShotId.get(edge.source);
      const vid = videoNodeActive.get(edge.target);
      if (srcShotId && vid) activeMap.set(srcShotId, vid);

      const targetShotId = shotNodeToShotId.get(edge.target);
      if (targetShotId) {
        const srcNode = nodeById.get(edge.source);
        if (srcNode?.type === "image" && typeof srcNode.data?.assetUrl === "string") {
          const anchor = readImageEdgeAnchor(
            edge.data as Record<string, unknown> | undefined
          );
          if (anchor.role === "first") {
            posterMap.set(targetShotId, srcNode.data.assetUrl);
          } else if (!fallbackPosterMap.has(targetShotId)) {
            fallbackPosterMap.set(targetShotId, srcNode.data.assetUrl);
          }
        }
      }
    }
    for (const [sid, url] of fallbackPosterMap) {
      if (!posterMap.has(sid)) posterMap.set(sid, url);
    }

    return {
      activeVersionByShotId: activeMap,
      posterByShotId: posterMap,
      shotNodeIdByShotId: shotIdToNodeId,
    };
  }, [nodes, edges]);

  const navList = visibleShots.length > 0 ? visibleShots : orderedShots;
  const selectedShot =
    orderedShots.find((s) => s.id === selectedShotId) ?? navList[0] ?? null;
  const selectedNavIdx = selectedShot
    ? navList.findIndex((s) => s.id === selectedShot.id)
    : -1;
  const selectedFullIdx = selectedShot
    ? orderedShots.findIndex((s) => s.id === selectedShot.id)
    : -1;

  const goPrevShot = useCallback(() => {
    if (selectedNavIdx > 0) setSelectedShotId(navList[selectedNavIdx - 1].id);
  }, [navList, selectedNavIdx, setSelectedShotId]);

  const goNextShot = useCallback(() => {
    if (selectedNavIdx >= 0 && selectedNavIdx + 1 < navList.length) {
      setSelectedShotId(navList[selectedNavIdx + 1].id);
    }
  }, [navList, selectedNavIdx, setSelectedShotId]);

  const isAttentionShot = useCallback(
    (s: Shot) =>
      (s.reviewStatus ?? "unreviewed") !== "ok" ||
      hasNewVersionToReview(s, generationsByShotId.get(s.id)),
    [generationsByShotId]
  );

  const hasPendingToReview = useMemo(
    () => orderedShots.some(isAttentionShot),
    [orderedShots, isAttentionShot]
  );

  const jumpToNextPending = useCallback(() => {
    if (orderedShots.length === 0) return;
    const startIdx = Math.max(0, selectedFullIdx);
    for (let offset = 1; offset <= orderedShots.length; offset++) {
      const candidate = orderedShots[(startIdx + offset) % orderedShots.length];
      if (isAttentionShot(candidate)) {
        if (
          filter !== "all" &&
          !matchesPolishFilter(
            candidate,
            filter,
            generationsByShotId.get(candidate.id)
          )
        ) {
          setFilterState("all");
          syncUrlParams(candidate.id, "all");
          setSelectedShotIdState(candidate.id);
          try {
            localStorage.setItem(reviewProgressKey(episode.id), candidate.id);
          } catch {
            // Ignore storage errors
          }
          return;
        }
        setSelectedShotId(candidate.id);
        return;
      }
    }
  }, [
    orderedShots,
    selectedFullIdx,
    isAttentionShot,
    filter,
    generationsByShotId,
    syncUrlParams,
    episode.id,
    setSelectedShotId,
  ]);

  return {
    filter,
    setFilter,
    orderedShots,
    navList,
    selectedShot,
    selectedFullIdx,
    hasPrev: selectedNavIdx > 0,
    hasNext: selectedNavIdx >= 0 && selectedNavIdx + 1 < navList.length,
    goPrevShot,
    goNextShot,
    setSelectedShotId,
    activeVersionByShotId,
    posterByShotId,
    shotNodeIdByShotId,
    hasPendingToReview,
    jumpToNextPending,
  };
}

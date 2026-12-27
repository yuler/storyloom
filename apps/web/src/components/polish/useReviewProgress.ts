import { useCallback, useEffect, useMemo, useState } from "react";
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

function readSavedReviewShot(episodeId: string): string | null {
  try {
    return localStorage.getItem(reviewProgressKey(episodeId));
  } catch {
    return null;
  }
}

function writeSavedReviewShot(episodeId: string, shotId: string) {
  try {
    localStorage.setItem(reviewProgressKey(episodeId), shotId);
  } catch {
    // Ignore storage quota errors
  }
}

function resolveInitialShotId(args: {
  episodeId: string;
  orderedShots: Shot[];
  urlShot: string | null;
  generationsByShotId: Map<string, GenerationView[]>;
}): string | null {
  const { episodeId, orderedShots, urlShot, generationsByShotId } = args;
  if (orderedShots.length === 0) return null;
  const validIds = new Set(orderedShots.map((s) => s.id));
  if (urlShot && validIds.has(urlShot)) return urlShot;
  const savedShot = readSavedReviewShot(episodeId);
  if (savedShot && validIds.has(savedShot)) return savedShot;
  const firstAttention = orderedShots.find(
    (s) =>
      (s.reviewStatus ?? "unreviewed") !== "ok" ||
      hasNewVersionToReview(s, generationsByShotId.get(s.id))
  );
  return firstAttention?.id ?? orderedShots[0].id;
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

  const [selection, setSelection] = useState<{
    episodeId: string;
    shotId: string | null;
  }>(() => ({
    episodeId: episode.id,
    shotId: resolveInitialShotId({
      episodeId: episode.id,
      orderedShots,
      urlShot: searchParams.get("shot"),
      generationsByShotId,
    }),
  }));

  const selectedShotId =
    selection.episodeId === episode.id ? selection.shotId : null;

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
      setSelection({ episodeId: episode.id, shotId: nextId });
      if (nextId) {
        writeSavedReviewShot(episode.id, nextId);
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
      if (selection.episodeId !== episode.id || selection.shotId !== null) {
        setSelection({ episodeId: episode.id, shotId: null });
      }
      return;
    }

    const validIds = new Set(orderedShots.map((s) => s.id));
    const urlShot = searchParams.get("shot");

    // Episode changed or current selection is missing/deleted: resolve fresh (StrictMode-safe).
    if (
      selection.episodeId !== episode.id ||
      !selection.shotId ||
      !validIds.has(selection.shotId)
    ) {
      const next = resolveInitialShotId({
        episodeId: episode.id,
        orderedShots,
        urlShot,
        generationsByShotId,
      });
      setSelection({ episodeId: episode.id, shotId: next });
      if (next) {
        writeSavedReviewShot(episode.id, next);
      }
      if (urlShot !== next) {
        syncUrlParams(next, filter);
      }
      return;
    }

    // Valid selection for this episode: keep localStorage and URL in sync.
    writeSavedReviewShot(episode.id, selection.shotId);
    if (urlShot !== selection.shotId) {
      syncUrlParams(selection.shotId, filter);
    }
  }, [
    episode.id,
    orderedShots,
    selection.episodeId,
    selection.shotId,
    searchParams,
    generationsByShotId,
    filter,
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
          setSelection({ episodeId: episode.id, shotId: candidate.id });
          writeSavedReviewShot(episode.id, candidate.id);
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

import type {
  DataChangedEvent,
  GenerationView,
  QueueSnapshot,
  QueueTaskView,
} from "@storyloom/shared";
import type { QueryClient } from "@tanstack/react-query";
import type { EpisodeDetail } from "@/lib/api";

function taskChanged(prev: QueueTaskView | undefined, next: QueueTaskView): boolean {
  if (!prev) return true;
  return (
    prev.status !== next.status ||
    prev.error !== next.error ||
    prev.assetId !== next.assetId ||
    prev.generationNote !== next.generationNote ||
    prev.shotReviewStatus !== next.shotReviewStatus ||
    prev.shotReviewNote !== next.shotReviewNote
  );
}

/**
 * Patch cached `["generations", episodeId]` entries directly from changed queue
 * tasks. Returns `allPatched = true` if every task matched an existing cached
 * generation (no newly-added generation missing from cache).
 */
export function patchGenerationsFromTasks(
  existing: GenerationView[],
  tasks: readonly QueueTaskView[]
): { next: GenerationView[]; changed: boolean; allMatched: boolean } {
  const taskByGenId = new Map(tasks.map((t) => [t.generationId, t]));
  const matchedGenIds = new Set<string>();
  let changed = false;

  const next = existing.map((gen) => {
    const task = taskByGenId.get(gen.id);
    if (!task) return gen;
    matchedGenIds.add(gen.id);

    const nextAssetId = task.assetId ?? gen.assetId;
    const nextAssetUrl = task.assetId
      ? `/api/assets/${task.assetId}/file`
      : gen.assetUrl;
    const nextNote =
      task.generationNote !== undefined ? task.generationNote : gen.note;

    if (
      gen.status === task.status &&
      gen.error === task.error &&
      gen.assetId === nextAssetId &&
      gen.assetUrl === nextAssetUrl &&
      gen.note === nextNote
    ) {
      return gen;
    }

    changed = true;
    return {
      ...gen,
      status: task.status,
      error: task.error,
      assetId: nextAssetId,
      assetUrl: nextAssetUrl,
      ...(nextNote !== undefined ? { note: nextNote } : {}),
    };
  });

  return {
    next: changed ? next : existing,
    changed,
    allMatched: matchedGenIds.size === taskByGenId.size,
  };
}

/**
 * Patch cached `["episode", episodeId]` shot review metadata directly from
 * changed queue tasks when present.
 */
export function patchEpisodeShotsFromTasks(
  episode: EpisodeDetail,
  tasks: readonly QueueTaskView[]
): { next: EpisodeDetail; changed: boolean } {
  const taskByShotId = new Map<string, QueueTaskView>();
  for (const task of tasks) {
    if (
      task.shotReviewStatus !== undefined ||
      task.shotReviewNote !== undefined
    ) {
      taskByShotId.set(task.shotId, task);
    }
  }
  if (taskByShotId.size === 0) {
    return { next: episode, changed: false };
  }

  let changed = false;
  const nextShots = episode.shots.map((shot) => {
    const task = taskByShotId.get(shot.id);
    if (!task) return shot;
    const nextStatus = task.shotReviewStatus ?? shot.reviewStatus;
    const nextNote =
      task.shotReviewNote !== undefined ? task.shotReviewNote : shot.reviewNote;
    if (shot.reviewStatus === nextStatus && shot.reviewNote === nextNote) {
      return shot;
    }
    changed = true;
    return {
      ...shot,
      reviewStatus: nextStatus,
      reviewNote: nextNote,
    };
  });

  return {
    next: changed ? { ...episode, shots: nextShots } : episode,
    changed,
  };
}

/**
 * Apply an incoming SSE QueueSnapshot diff to TanStack Query cache with
 * episode-scoped `setQueryData` patches and targeted invalidations instead of
 * globally invalidating `["episode"]` or `["generations"]`.
 */
export function syncQueueSnapshotToCache(
  queryClient: QueryClient,
  prev: QueueSnapshot | undefined,
  next: QueueSnapshot
): void {
  const prevById = new Map((prev?.tasks ?? []).map((t) => [t.id, t]));
  const nextById = new Map(next.tasks.map((t) => [t.id, t]));

  const changedByEpisode = new Map<string, QueueTaskView[]>();
  const needsGenInvalidateEpisodes = new Set<string>();
  const newlyDoneEpisodes = new Set<string>();

  for (const task of next.tasks) {
    const oldTask = prevById.get(task.id);
    if (!prev) {
      // Initial snapshot on SSE connect: patch already-cached episodes without invalidating.
      const list = changedByEpisode.get(task.episodeId) ?? [];
      list.push(task);
      changedByEpisode.set(task.episodeId, list);
      continue;
    }
    if (!taskChanged(oldTask, task)) continue;

    const list = changedByEpisode.get(task.episodeId) ?? [];
    list.push(task);
    changedByEpisode.set(task.episodeId, list);

    if (task.status === "done" && oldTask?.status !== "done") {
      newlyDoneEpisodes.add(task.episodeId);
      // Hydrate server-populated fields like completedAt / assetSize.
      needsGenInvalidateEpisodes.add(task.episodeId);
    }
  }

  // Tasks removed from queue snapshot (e.g. cleared or deleted).
  if (prev) {
    for (const oldTask of prev.tasks) {
      if (!nextById.has(oldTask.id)) {
        needsGenInvalidateEpisodes.add(oldTask.episodeId);
      }
    }
  }

  for (const [episodeId, tasks] of changedByEpisode) {
    const genKey = ["generations", episodeId] as const;
    const cachedGens = queryClient.getQueryData<GenerationView[]>(genKey);
    if (cachedGens) {
      const patched = patchGenerationsFromTasks(cachedGens, tasks);
      if (patched.changed) {
        queryClient.setQueryData(genKey, patched.next);
      }
      if (prev && !patched.allMatched) {
        needsGenInvalidateEpisodes.add(episodeId);
      }
    }

    const epKey = ["episode", episodeId] as const;
    const cachedEp = queryClient.getQueryData<EpisodeDetail>(epKey);
    if (cachedEp) {
      const patchedEp = patchEpisodeShotsFromTasks(cachedEp, tasks);
      if (patchedEp.changed) {
        queryClient.setQueryData(epKey, patchedEp.next);
      }
    }
  }

  for (const episodeId of needsGenInvalidateEpisodes) {
    void queryClient.invalidateQueries({
      queryKey: ["generations", episodeId],
    });
  }

  for (const episodeId of newlyDoneEpisodes) {
    void queryClient.invalidateQueries({
      queryKey: ["episode", episodeId],
    });
  }
}

/**
 * Scope `data_changed` SSE invalidations by `episodeId` / `projectId` whenever
 * the payload provides them.
 */
export function applyDataChangedToCache(
  queryClient: QueryClient,
  payload: DataChangedEvent
): void {
  const resources = new Set(payload.resources);

  if (resources.has("projects")) {
    void queryClient.invalidateQueries({ queryKey: ["projects"] });
  }
  if (resources.has("characters")) {
    void queryClient.invalidateQueries({ queryKey: ["characters"] });
  }
  if (resources.has("episodes") || resources.has("shots")) {
    if (payload.episodeId) {
      void queryClient.invalidateQueries({
        queryKey: ["episode", payload.episodeId],
      });
    } else {
      void queryClient.invalidateQueries({ queryKey: ["episode"] });
    }
  }
  if (resources.has("projects") || resources.has("assets")) {
    if (payload.projectId) {
      void queryClient.invalidateQueries({
        queryKey: ["projectAssets", payload.projectId],
      });
    } else {
      void queryClient.invalidateQueries({ queryKey: ["projectAssets"] });
    }
  }
  if (resources.has("generations")) {
    if (payload.episodeId) {
      void queryClient.invalidateQueries({
        queryKey: ["generations", payload.episodeId],
      });
    } else {
      void queryClient.invalidateQueries({ queryKey: ["generations"] });
    }
  }
}

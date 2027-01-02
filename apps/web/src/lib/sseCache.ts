import type {
  DataChangedEvent,
  GenerationView,
  QueueSnapshot,
  QueueTaskView,
} from "@storyloom/shared";
import type { QueryClient } from "@tanstack/react-query";
import type { EpisodeDetail } from "@/lib/api";

function taskChanged(
  prev: QueueTaskView | undefined,
  next: QueueTaskView
): boolean {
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
 * tasks. Returns `allMatched = true` if every task matched an existing cached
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
 * Patch cached `["episode", episodeId]` shot review metadata AND newly-completed
 * video node `activeVersionId` directly from changed queue tasks, avoiding full
 * episode refetches during batch rendering.
 */
export function patchEpisodeShotsFromTasks(
  episode: EpisodeDetail,
  tasks: readonly QueueTaskView[],
  newlyDoneTasks: readonly QueueTaskView[] = []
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

  let shotsChanged = false;
  const nextShots =
    taskByShotId.size === 0
      ? episode.shots
      : episode.shots.map((shot) => {
          const task = taskByShotId.get(shot.id);
          if (!task) return shot;
          const nextStatus = task.shotReviewStatus ?? shot.reviewStatus;
          const nextNote =
            task.shotReviewNote !== undefined
              ? task.shotReviewNote
              : shot.reviewNote;
          if (
            shot.reviewStatus === nextStatus &&
            shot.reviewNote === nextNote
          ) {
            return shot;
          }
          shotsChanged = true;
          return {
            ...shot,
            reviewStatus: nextStatus,
            reviewNote: nextNote,
          };
        });

  // Mirror server's `setCanvasActiveVersionForShot` for newly completed tasks so
  // the canvas video node switches to the fresh render without refetching the episode.
  let canvasChanged = false;
  let scenesChanged = false;
  let nextCanvas = episode.canvas;
  let nextScenes = episode.scenes;

  const patchCanvasActiveVersion = (
    cv: EpisodeDetail["canvas"],
    doneGenByShotId: Map<string, string>
  ): { canvas: EpisodeDetail["canvas"]; changed: boolean } => {
    if (cv.nodes.length === 0) return { canvas: cv, changed: false };
    const shotNodeIdToGenId = new Map<string, string>();
    for (const node of cv.nodes) {
      if (node.type === "shot" && typeof node.data?.shotId === "string") {
        const genId = doneGenByShotId.get(node.data.shotId);
        if (genId) shotNodeIdToGenId.set(node.id, genId);
      }
    }
    if (shotNodeIdToGenId.size === 0) return { canvas: cv, changed: false };
    const videoNodeIdToGenId = new Map<string, string>();
    for (const edge of cv.edges) {
      const genId = shotNodeIdToGenId.get(edge.source);
      if (genId) videoNodeIdToGenId.set(edge.target, genId);
    }
    if (videoNodeIdToGenId.size === 0) return { canvas: cv, changed: false };
    let localChanged = false;
    const nextNodes = cv.nodes.map((node) => {
      if (node.type !== "video") return node;
      const genId = videoNodeIdToGenId.get(node.id);
      if (!genId || node.data.activeVersionId === genId) return node;
      localChanged = true;
      return {
        ...node,
        data: {
          ...node.data,
          activeVersionId: genId,
        },
      };
    });
    return localChanged
      ? { canvas: { ...cv, nodes: nextNodes }, changed: true }
      : { canvas: cv, changed: false };
  };

  if (newlyDoneTasks.length > 0) {
    const doneGenByShotId = new Map<string, string>();
    for (const task of newlyDoneTasks) {
      doneGenByShotId.set(task.shotId, task.generationId);
    }
    const epRes = patchCanvasActiveVersion(episode.canvas, doneGenByShotId);
    if (epRes.changed) {
      canvasChanged = true;
      nextCanvas = epRes.canvas;
    }
    if (episode.scenes && episode.scenes.length > 0) {
      const updatedScenes = episode.scenes.map((sc) => {
        const scRes = patchCanvasActiveVersion(sc.canvas, doneGenByShotId);
        if (scRes.changed) {
          scenesChanged = true;
          return { ...sc, canvas: scRes.canvas };
        }
        return sc;
      });
      if (scenesChanged) nextScenes = updatedScenes;
    }
  }

  if (!shotsChanged && !canvasChanged && !scenesChanged) {
    return { next: episode, changed: false };
  }

  return {
    next: {
      ...episode,
      ...(shotsChanged ? { shots: nextShots } : {}),
      ...(canvasChanged ? { canvas: nextCanvas } : {}),
      ...(scenesChanged ? { scenes: nextScenes } : {}),
    },
    changed: true,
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
  const newlyDoneByEpisode = new Map<string, QueueTaskView[]>();
  const needsGenInvalidateEpisodes = new Set<string>();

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
      const doneList = newlyDoneByEpisode.get(task.episodeId) ?? [];
      doneList.push(task);
      newlyDoneByEpisode.set(task.episodeId, doneList);
      // Hydrate server-populated generation fields like completedAt / assetSize.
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
      const patchedEp = patchEpisodeShotsFromTasks(
        cachedEp,
        tasks,
        newlyDoneByEpisode.get(episodeId)
      );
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
}

/**
 * Scope `data_changed` SSE invalidations by `episodeId` / `projectId` whenever
 * the payload provides them, and ignore self-originated echoes whose local
 * mutation already updated the cache.
 */
export function applyDataChangedToCache(
  queryClient: QueryClient,
  payload: DataChangedEvent,
  localClientId?: string
): void {
  if (localClientId && payload.clientId && payload.clientId === localClientId) {
    return;
  }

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
    } else if (resources.has("assets")) {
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

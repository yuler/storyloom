export interface ShotOrderable {
  id: string;
  sceneId?: string | null;
  sortOrder?: number | null;
  createdAt: string;
}

export interface SceneOrderable {
  id: string;
  sortOrder?: number | null;
  createdAt?: string;
}

export interface StoryboardShotOrderable {
  order: number;
  syncedShotId?: string | null;
}

export function sortScenes<T extends SceneOrderable>(
  scenes: readonly T[]
): T[] {
  return [...scenes].sort(
    (a, b) =>
      (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
      (a.createdAt ?? "").localeCompare(b.createdAt ?? "")
  );
}

/**
 * Order shots canonically across an episode:
 * - Multi-scene episodes: ordered by scene sortOrder first, then shot sortOrder within each scene.
 * - Single-scene (or legacy) episodes: ordered by shot sortOrder, with optional legacy storyboard order fallback.
 */
export function orderEpisodeShots<T extends ShotOrderable>(
  shots: readonly T[],
  options?: {
    scenes?: readonly SceneOrderable[] | null;
    storyboardShots?: readonly StoryboardShotOrderable[] | null;
  }
): T[] {
  const scenes = options?.scenes;
  if (scenes && scenes.length > 1) {
    const orderedScenes = sortScenes(scenes);
    const sceneRank = new Map(orderedScenes.map((s, idx) => [s.id, idx]));
    return [...shots].sort((a, b) => {
      const ra = a.sceneId
        ? (sceneRank.get(a.sceneId) ?? Number.MAX_SAFE_INTEGER)
        : Number.MAX_SAFE_INTEGER;
      const rb = b.sceneId
        ? (sceneRank.get(b.sceneId) ?? Number.MAX_SAFE_INTEGER)
        : Number.MAX_SAFE_INTEGER;
      if (ra !== rb) return ra - rb;
      return (
        (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
        a.createdAt.localeCompare(b.createdAt)
      );
    });
  }

  const sorted = [...shots].sort(
    (a, b) =>
      (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
      a.createdAt.localeCompare(b.createdAt)
  );

  const sbShots = options?.storyboardShots;
  if (!sbShots || sbShots.length === 0) return sorted;

  const byId = new Map(sorted.map((s) => [s.id, s]));
  const ordered: T[] = [];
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
    if (!seen.has(row.id)) {
      ordered.push(row);
      seen.add(row.id);
    }
  }
  return ordered;
}

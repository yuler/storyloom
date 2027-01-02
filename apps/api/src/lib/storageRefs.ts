import type {
  CanvasData,
  EpisodeExport,
  EpisodeStoryboard,
} from "@storyloom/shared";
import { parseJson } from "./ids";
import { findActiveVersionByShotId } from "./stitch";

export interface EpisodeAssetRefs {
  activeVersionByShotId: Map<string, string>;
  exportAssetIds: Set<string>;
  shotImageAssetIds: Map<string, Set<string>>;
  episodeImageAssetIds: Set<string>;
  allReferencedAssetIds: Set<string>;
}

export interface EpisodeJsonColumns {
  canvasJson: string;
  storyboardJson: string | null;
  lastExportJson: string | null;
}

export interface SceneJsonColumns {
  canvasJson: string;
  bgmAssetId?: string | null;
}

export function collectEpisodeAssetRefs(
  ep: EpisodeJsonColumns,
  sceneRows?: ReadonlyArray<SceneJsonColumns>
): EpisodeAssetRefs {
  const canvases: CanvasData[] = [
    parseJson<CanvasData>(ep.canvasJson, { nodes: [], edges: [] }),
    ...(sceneRows ?? []).map((sc) =>
      parseJson<CanvasData>(sc.canvasJson, { nodes: [], edges: [] })
    ),
  ];
  const storyboard = ep.storyboardJson
    ? parseJson<EpisodeStoryboard | null>(ep.storyboardJson, null)
    : null;
  const lastExport = ep.lastExportJson
    ? parseJson<EpisodeExport | null>(ep.lastExportJson, null)
    : null;

  const activeVersionByShotId = new Map<string, string>();
  const exportAssetIds = new Set<string>();
  const shotImageAssetIds = new Map<string, Set<string>>();
  const episodeImageAssetIds = new Set<string>();
  const allReferencedAssetIds = new Set<string>();

  const addShotImage = (shotId: string, assetId: string) => {
    let set = shotImageAssetIds.get(shotId);
    if (!set) {
      set = new Set<string>();
      shotImageAssetIds.set(shotId, set);
    }
    set.add(assetId);
    allReferencedAssetIds.add(assetId);
  };

  if (lastExport?.videoAssetId) {
    exportAssetIds.add(lastExport.videoAssetId);
    allReferencedAssetIds.add(lastExport.videoAssetId);
  }
  if (lastExport?.srtAssetId) {
    exportAssetIds.add(lastExport.srtAssetId);
    allReferencedAssetIds.add(lastExport.srtAssetId);
  }
  for (const sc of sceneRows ?? []) {
    if (sc.bgmAssetId && sc.bgmAssetId.trim()) {
      episodeImageAssetIds.add(sc.bgmAssetId);
      allReferencedAssetIds.add(sc.bgmAssetId);
    }
  }

  for (const canvas of canvases) {
    for (const [shotId, activeId] of findActiveVersionByShotId(canvas)) {
      activeVersionByShotId.set(shotId, activeId);
    }
    // Map canvas shot nodes and image nodes connected to them
    const shotNodeToShotId = new Map<string, string>();
    const imageNodeAssetId = new Map<string, string>();
    for (const node of canvas.nodes ?? []) {
      const data = node.data as Record<string, unknown> | undefined;
      if (node.type === "shot" && typeof data?.shotId === "string") {
        shotNodeToShotId.set(node.id, data.shotId);
      } else if (
        node.type === "image" &&
        typeof data?.assetId === "string" &&
        data.assetId.trim()
      ) {
        imageNodeAssetId.set(node.id, data.assetId);
      } else if (typeof data?.assetId === "string" && data.assetId.trim()) {
        episodeImageAssetIds.add(data.assetId);
        allReferencedAssetIds.add(data.assetId);
      }
    }

    const linkedImageNodes = new Set<string>();
    for (const edge of canvas.edges ?? []) {
      const assetId = imageNodeAssetId.get(edge.source);
      const shotId = shotNodeToShotId.get(edge.target);
      if (assetId && shotId) {
        addShotImage(shotId, assetId);
        linkedImageNodes.add(edge.source);
      }
    }
    for (const [nodeId, assetId] of imageNodeAssetId) {
      if (!linkedImageNodes.has(nodeId)) {
        episodeImageAssetIds.add(assetId);
        allReferencedAssetIds.add(assetId);
      }
    }
  }

  // Collect storyboard keyframe assetIds
  for (const sbShot of storyboard?.shots ?? []) {
    const targetShotId = sbShot.syncedShotId ?? null;
    const ids: string[] = [];
    if (typeof sbShot.imageAssetId === "string" && sbShot.imageAssetId.trim()) {
      ids.push(sbShot.imageAssetId);
    }
    for (const kf of sbShot.keyframes ?? []) {
      if (typeof kf.assetId === "string" && kf.assetId.trim()) {
        ids.push(kf.assetId);
      }
    }
    for (const id of ids) {
      if (targetShotId) {
        addShotImage(targetShotId, id);
      } else {
        episodeImageAssetIds.add(id);
        allReferencedAssetIds.add(id);
      }
    }
  }

  return {
    activeVersionByShotId,
    exportAssetIds,
    shotImageAssetIds,
    episodeImageAssetIds,
    allReferencedAssetIds,
  };
}

export interface GenerationLike {
  id: string;
  status: string;
  assetId: string | null;
  discardedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

/**
 * Resolve the single "current / active" generation for a shot:
 * 1. Explicit canvas `activeVersionId` if it exists and is not discarded.
 * 2. Latest non-discarded `done` generation with an asset.
 */
export function resolveActiveGenerationId(
  shotGenerations: GenerationLike[],
  explicitActiveId?: string | null
): string | null {
  if (explicitActiveId) {
    const match = shotGenerations.find(
      (g) => g.id === explicitActiveId && !g.discardedAt
    );
    if (match) return match.id;
  }

  const doneNonDiscarded = shotGenerations
    .filter((g) => !g.discardedAt && g.status === "done" && Boolean(g.assetId))
    .sort((a, b) => {
      const ta = a.completedAt || a.createdAt;
      const tb = b.completedAt || b.createdAt;
      return tb.localeCompare(ta);
    });

  return doneNonDiscarded[0]?.id ?? null;
}

import {
  isGenerationDiscarded,
  readImageEdgeAnchor,
  type GenerationView,
  type Shot,
} from "@storyloom/shared";
import type { Edge } from "@xyflow/react";
import type { ImageFlowNode, StoryFlowNode } from "@/types/canvas";

export type AutoHandoffState = "waiting" | "extracted" | "manual_override";

export interface AutoHandoffInfo {
  targetShotId: string;
  targetShotName: string;
  prevShotId: string;
  prevShotName: string;
  prevHasVideo: boolean;
  state: AutoHandoffState;
}

function orderShotsPreservingSceneRank(
  shots: ReadonlyArray<Shot>
): Shot[] {
  const sceneRank = new Map<string, number>();
  for (const s of shots) {
    if (s.sceneId && !sceneRank.has(s.sceneId)) {
      sceneRank.set(s.sceneId, sceneRank.size);
    }
  }
  const hasMultiScene = sceneRank.size > 1;
  return [...shots].sort((a, b) => {
    if (hasMultiScene) {
      const ra = a.sceneId
        ? (sceneRank.get(a.sceneId) ?? Number.MAX_SAFE_INTEGER)
        : Number.MAX_SAFE_INTEGER;
      const rb = b.sceneId
        ? (sceneRank.get(b.sceneId) ?? Number.MAX_SAFE_INTEGER)
        : Number.MAX_SAFE_INTEGER;
      if (ra !== rb) return ra - rb;
    }
    return (
      (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
      a.createdAt.localeCompare(b.createdAt)
    );
  });
}

function findPrecedingShot(
  shotId: string,
  shotsById: ReadonlyMap<string, Shot>
): Shot | null {
  const ordered = orderShotsPreservingSceneRank(Array.from(shotsById.values()));
  const idx = ordered.findIndex((s) => s.id === shotId);
  return idx > 0 ? (ordered[idx - 1] ?? null) : null;
}

/**
 * Derive whether an image node serves as the first frame of a chained long-take
 * (`i2v` + `continueFromPrev: true`) shot with a preceding shot.
 *
 * Returns `null` when the node is a Gemini mirror (`mirrorOfNodeId`) or does not
 * feed the `first` frame slot of a chained `i2v` shot.
 */
export function resolveImageNodeAutoHandoff(params: {
  node: ImageFlowNode;
  nodes: ReadonlyArray<StoryFlowNode>;
  edges: ReadonlyArray<Pick<Edge, "source" | "target" | "data">>;
  shotsById: ReadonlyMap<string, Shot>;
  generationsByShotId?: ReadonlyMap<string, GenerationView[]>;
}): AutoHandoffInfo | null {
  const { node, nodes, edges, shotsById, generationsByShotId } = params;
  if (node.data.mirrorOfNodeId) return null;

  let targetShot: Shot | null = null;
  for (const edge of edges) {
    if (edge.source !== node.id) continue;
    const anchor = readImageEdgeAnchor(
      edge.data as Record<string, unknown> | undefined
    );
    if (anchor.role !== "first") continue;
    const target = nodes.find((n) => n.id === edge.target);
    if (!target || target.type !== "shot") continue;
    const shot = shotsById.get(target.data.shotId);
    if (!shot || shot.mode !== "i2v" || !shot.continueFromPrev) continue;
    targetShot = shot;
    break;
  }

  if (!targetShot) return null;

  const prevShot = findPrecedingShot(targetShot.id, shotsById);
  if (!prevShot) return null;

  const prevGens = generationsByShotId?.get(prevShot.id);
  const prevHasVideo = Boolean(
    prevGens?.some((g) => g.status === "done" && !isGenerationDiscarded(g))
  );

  const hasImage = Boolean(node.data.assetUrl || node.data.assetId);
  const state: AutoHandoffState = !hasImage
    ? "waiting"
    : node.data.extractedFromShotId
      ? "extracted"
      : "manual_override";

  return {
    targetShotId: targetShot.id,
    targetShotName: targetShot.name,
    prevShotId: prevShot.id,
    prevShotName: prevShot.name,
    prevHasVideo,
    state,
  };
}

/**
 * True when a wired image edge is an auto-handoff first-frame slot (either
 * waiting for extraction or already auto-extracted from the preceding video)
 * that should be excluded from Gemini keyframe readiness counts.
 */
export function isExcludedAutoHandoffSlot(params: {
  sourceNode: ImageFlowNode;
  edgeData?: Record<string, unknown>;
  targetShot: Shot | undefined;
}): boolean {
  const { sourceNode, edgeData, targetShot } = params;
  if (!targetShot || targetShot.mode !== "i2v" || !targetShot.continueFromPrev) {
    return false;
  }
  if (sourceNode.data.mirrorOfNodeId) return false;
  const anchor = readImageEdgeAnchor(edgeData);
  if (anchor.role !== "first") return false;

  const hasImage = Boolean(sourceNode.data.assetUrl || sourceNode.data.assetId);
  if (!hasImage) return true;
  return Boolean(sourceNode.data.extractedFromShotId);
}

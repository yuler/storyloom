import type { CanvasNode } from "./schemas";

export interface CanvasShotReconcileShot {
  id: string;
  sceneId?: string | null;
  sortOrder?: number | null;
  createdAt?: string;
}

function shotNodeId(node: CanvasNode): string | null {
  if (node.type !== "shot") return null;
  return typeof node.data.shotId === "string" && node.data.shotId.trim()
    ? node.data.shotId
    : null;
}

function compareShotOrder(
  a: CanvasShotReconcileShot,
  b: CanvasShotReconcileShot,
  sceneOrderMap?: ReadonlyMap<string, number>
): number {
  if (sceneOrderMap && sceneOrderMap.size > 0) {
    const sa = a.sceneId ? (sceneOrderMap.get(a.sceneId) ?? 9999) : 9999;
    const sb = b.sceneId ? (sceneOrderMap.get(b.sceneId) ?? 9999) : 9999;
    if (sa !== sb) return sa - sb;
  }
  return (
    (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
    (a.createdAt ?? "").localeCompare(b.createdAt ?? "") ||
    a.id.localeCompare(b.id)
  );
}

function compareCanvasShotNodes(a: CanvasNode, b: CanvasNode): number {
  return a.position.y - b.position.y || a.position.x - b.position.x || a.id.localeCompare(b.id);
}

/**
 * After storyboard regeneration, canvas shot nodes can still point at deleted
 * shot IDs. Remap those orphan nodes onto live shots that are missing from the
 * canvas, matching canvas row order to shot sort order (respecting scene order).
 */
export function remapOrphanCanvasShotIds<TNode extends CanvasNode = CanvasNode>(args: {
  shots: ReadonlyArray<CanvasShotReconcileShot>;
  nodes: TNode[];
  sceneOrderMap?: ReadonlyMap<string, number>;
}): { nodes: TNode[]; updated: boolean } {
  const { shots, nodes, sceneOrderMap } = args;
  const liveIds = new Set(shots.map((shot) => shot.id));
  const claimed = new Set<string>();
  for (const node of nodes) {
    const id = shotNodeId(node);
    if (id && liveIds.has(id)) claimed.add(id);
  }

  const unmatchedShots = [...shots]
    .filter((shot) => !claimed.has(shot.id))
    .sort((a, b) => compareShotOrder(a, b, sceneOrderMap));
  const orphanNodes = nodes
    .filter((node) => {
      const id = shotNodeId(node);
      return Boolean(id && !liveIds.has(id));
    })
    .sort(compareCanvasShotNodes);

  const pairCount = Math.min(unmatchedShots.length, orphanNodes.length);
  if (pairCount === 0) {
    return { nodes, updated: false };
  }

  const remapByNodeId = new Map<string, string>();
  for (let i = 0; i < pairCount; i++) {
    remapByNodeId.set(orphanNodes[i]!.id, unmatchedShots[i]!.id);
  }

  return {
    nodes: nodes.map((node) => {
      const nextShotId = remapByNodeId.get(node.id);
      if (!nextShotId) return node;
      return {
        ...node,
        data: { ...node.data, shotId: nextShotId },
      };
    }),
    updated: true,
  };
}

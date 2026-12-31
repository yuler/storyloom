import type { AppDb } from "../db";
import { updateCanvasForShot } from "./sceneCanvas";

/**
 * Update the `activeVersionId` on any video node connected downstream of `shotId`.
 * Pass `undefined` to clear `activeVersionId` so the node falls back to latest active version.
 */
export async function setCanvasActiveVersionForShot(
  db: AppDb,
  episodeId: string,
  shotId: string,
  generationId: string | undefined
): Promise<boolean> {
  return updateCanvasForShot(db, episodeId, shotId, (canvas) => {
    const shotNodeIds = new Set(
      canvas.nodes
        .filter((n) => n.type === "shot" && n.data?.shotId === shotId)
        .map((n) => n.id)
    );
    if (shotNodeIds.size === 0) return { canvas, changed: false };

    const videoNodeIds = new Set(
      canvas.edges
        .filter((e) => shotNodeIds.has(e.source))
        .map((e) => e.target)
    );
    if (videoNodeIds.size === 0) return { canvas, changed: false };

    let changed = false;
    const nextNodes = canvas.nodes.map((node) => {
      if (node.type !== "video" || !videoNodeIds.has(node.id)) return node;
      const prev = node.data?.activeVersionId;
      if (generationId === undefined) {
        if (prev === undefined) return node;
        changed = true;
        const { activeVersionId: _ignored, ...rest } = node.data ?? {};
        return { ...node, data: rest };
      }
      if (prev === generationId) return node;
      changed = true;
      return {
        ...node,
        data: { ...node.data, activeVersionId: generationId },
      };
    });

    if (!changed) return { canvas, changed: false };
    return { canvas: { ...canvas, nodes: nextNodes }, changed: true };
  });
}

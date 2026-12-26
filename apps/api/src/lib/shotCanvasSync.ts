import type { CanvasData } from "@storyloom/shared";
import { eq } from "drizzle-orm";
import type { AppDb } from "../db";
import { episodes } from "../db/schema";
import { nowIso, parseJson } from "./ids";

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
  const ep = await db.query.episodes.findFirst({
    where: eq(episodes.id, episodeId),
  });
  if (!ep) return false;

  const canvas = parseJson<CanvasData>(ep.canvasJson, { nodes: [], edges: [] });
  const shotNodeIds = new Set(
    canvas.nodes
      .filter((n) => n.type === "shot" && n.data?.shotId === shotId)
      .map((n) => n.id)
  );
  if (shotNodeIds.size === 0) return false;

  const videoNodeIds = new Set(
    canvas.edges
      .filter((e) => shotNodeIds.has(e.source))
      .map((e) => e.target)
  );
  if (videoNodeIds.size === 0) return false;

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

  if (!changed) return false;

  const nextCanvas: CanvasData = { ...canvas, nodes: nextNodes };
  await db
    .update(episodes)
    .set({ canvasJson: JSON.stringify(nextCanvas), updatedAt: nowIso() })
    .where(eq(episodes.id, episodeId));
  return true;
}

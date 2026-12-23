import type { EpisodeStoryboard, Shot } from "@storyloom/shared";
import type { Edge } from "@xyflow/react";
import type { StoryFlowNode } from "@/types/canvas";

const CHAR_X = 60;
const IMAGE_X = 380;
const SHOT_X = 700;
const VIDEO_X = 1040;
const ROW_HEIGHT = 270;
const CHAR_ROW_HEIGHT = 240;
const START_Y = 80;

/**
 * Re-lay out canvas nodes in shot sortOrder (falling back to legacy storyboard order
 * or current Y order) without altering node data or edges.
 */
export function arrangeCanvasNodes(
  nodes: StoryFlowNode[],
  edges: Edge[],
  shotsOrStoryboard?:
    | ReadonlyArray<Pick<Shot, "id" | "sortOrder">>
    | EpisodeStoryboard
    | null
): StoryFlowNode[] {
  const orderByShotId = new Map<string, number>();
  if (Array.isArray(shotsOrStoryboard)) {
    shotsOrStoryboard.forEach((shot, idx) => {
      orderByShotId.set(shot.id, shot.sortOrder ?? idx);
    });
  } else if (shotsOrStoryboard && "shots" in shotsOrStoryboard) {
    for (const plan of shotsOrStoryboard.shots ?? []) {
      if (plan.syncedShotId) {
        orderByShotId.set(plan.syncedShotId, plan.order);
      }
    }
  }

  const shotNodes = nodes
    .filter((n) => n.type === "shot")
    .sort((a, b) => {
      const oa = orderByShotId.get(a.data.shotId);
      const ob = orderByShotId.get(b.data.shotId);
      if (oa !== undefined && ob !== undefined) return oa - ob;
      if (oa !== undefined) return -1;
      if (ob !== undefined) return 1;
      return a.position.y - b.position.y || a.position.x - b.position.x;
    });

  const positions = new Map<string, { x: number; y: number }>();

  const characterNodes = nodes
    .filter((n) => n.type === "character")
    .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
  characterNodes.forEach((n, idx) => {
    positions.set(n.id, { x: CHAR_X, y: START_Y + idx * CHAR_ROW_HEIGHT });
  });

  const byId = new Map(nodes.map((n) => [n.id, n]));
  const placedImages = new Set<string>();
  const placedVideos = new Set<string>();

  shotNodes.forEach((shotNode, idx) => {
    const y = START_Y + idx * ROW_HEIGHT;
    positions.set(shotNode.id, { x: SHOT_X, y });

    const linkedImages = edges
      .filter((e) => e.target === shotNode.id)
      .map((e) => byId.get(e.source))
      .filter((n): n is StoryFlowNode => n?.type === "image");
    linkedImages.forEach((img, imgIdx) => {
      if (placedImages.has(img.id)) return;
      placedImages.add(img.id);
      positions.set(img.id, { x: IMAGE_X, y: y + imgIdx * 24 });
    });

    const linkedVideos = edges
      .filter((e) => e.source === shotNode.id)
      .map((e) => byId.get(e.target))
      .filter((n): n is StoryFlowNode => n?.type === "video");
    linkedVideos.forEach((vid, vidIdx) => {
      if (placedVideos.has(vid.id)) return;
      placedVideos.add(vid.id);
      positions.set(vid.id, { x: VIDEO_X, y: y + vidIdx * 24 });
    });
  });

  // Place any standalone image/video nodes neatly below the last shot row.
  let extraY = START_Y + shotNodes.length * ROW_HEIGHT;
  for (const n of nodes) {
    if (positions.has(n.id)) continue;
    const x = n.type === "image" ? IMAGE_X : n.type === "video" ? VIDEO_X : SHOT_X;
    positions.set(n.id, { x, y: extraY });
    extraY += ROW_HEIGHT;
  }

  return nodes.map((n) => {
    const pos = positions.get(n.id);
    return pos ? { ...n, position: pos } : n;
  });
}

import {
  compareFrameAnchorRoles,
  readImageEdgeAnchor,
  type EpisodeStoryboard,
  type Shot,
} from "@storyloom/shared";
import type { Edge } from "@xyflow/react";
import type { StoryFlowNode } from "@/types/canvas";

const CHAR_X = 60;
const IMAGE_X = 380;
const IMAGE_COL_STEP = 220;
const IMAGE_TO_SHOT_OFFSET = 320;
const SHOT_TO_VIDEO_OFFSET = 340;
const DEFAULT_NODE_HEIGHT = 210;
const ROW_GAP = 60;
const CHAR_ROW_GAP = 40;
const START_Y = 80;

type ShotLayoutInfo = Pick<Shot, "id" | "sortOrder"> & {
  prompt?: string;
  subtitle?: string;
};

function estimateTextLines(text: string, charsPerLine = 18): number {
  return text
    .split("\n")
    .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / charsPerLine)), 0);
}

function resolveNodeHeight(
  node: StoryFlowNode,
  shotInfoById: Map<string, ShotLayoutInfo>,
  aspectRatio?: { width: number; height: number }
): number {
  const measured = node.measured?.height;
  if (typeof measured === "number" && measured > 0) {
    return Math.ceil(measured);
  }
  if (aspectRatio && aspectRatio.width > 0 && aspectRatio.height > 0) {
    const r = aspectRatio.width / aspectRatio.height;
    if (node.type === "image") {
      const innerW = r < 0.95 ? 124 : r <= 1.05 ? 140 : 172;
      return Math.max(DEFAULT_NODE_HEIGHT, Math.ceil(innerW / r) + 74);
    }
    if (node.type === "video") {
      const innerW = r < 0.95 ? 156 : r <= 1.05 ? 188 : 236;
      return Math.max(DEFAULT_NODE_HEIGHT, Math.ceil(innerW / r) + 88);
    }
  }
  if (node.type === "shot") {
    const info = shotInfoById.get(node.data.shotId);
    if (info?.prompt) {
      const promptLines = estimateTextLines(info.prompt, 18);
      const promptHeight = Math.max(48, promptLines * 20);
      const subText = info.subtitle?.trim();
      const subtitleHeight = subText ? estimateTextLines(subText, 18) * 18 + 24 : 0;
      return Math.max(DEFAULT_NODE_HEIGHT, promptHeight + subtitleHeight + 96);
    }
  }
  return DEFAULT_NODE_HEIGHT;
}

/**
 * Re-lay out canvas nodes in shot sortOrder (falling back to legacy storyboard order
 * or current Y order) without altering node data or edges.
 * Rows size dynamically to the tallest node (using measured or estimated height)
 * and vertically center image, shot, and video nodes within each row.
 */
export function arrangeCanvasNodes(
  nodes: StoryFlowNode[],
  edges: Edge[],
  shotsOrStoryboard?:
    | ReadonlyArray<ShotLayoutInfo>
    | EpisodeStoryboard
    | null,
  aspectRatio?: { width: number; height: number }
): StoryFlowNode[] {
  const orderByShotId = new Map<string, number>();
  const shotInfoById = new Map<string, ShotLayoutInfo>();
  if (Array.isArray(shotsOrStoryboard)) {
    shotsOrStoryboard.forEach((shot, idx) => {
      orderByShotId.set(shot.id, shot.sortOrder ?? idx);
      shotInfoById.set(shot.id, shot);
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
  let nextCharY = START_Y;
  characterNodes.forEach((n) => {
    positions.set(n.id, { x: CHAR_X, y: nextCharY });
    const h = n.measured?.height && n.measured.height > 0 ? Math.ceil(n.measured.height) : 200;
    nextCharY += h + CHAR_ROW_GAP;
  });

  const byId = new Map(nodes.map((n) => [n.id, n]));
  const placedImages = new Set<string>();
  const placedVideos = new Set<string>();

  const linkedImagesByShot = new Map<string, StoryFlowNode[]>();
  let maxKeyframes = 1;
  shotNodes.forEach((shotNode) => {
    const linkedImages = edges
      .filter((e) => e.target === shotNode.id)
      .map((e) => ({
        node: byId.get(e.source),
        anchor: readImageEdgeAnchor(e.data as Record<string, unknown> | undefined),
      }))
      .filter(
        (item): item is { node: StoryFlowNode; anchor: ReturnType<typeof readImageEdgeAnchor> } =>
          item.node?.type === "image"
      )
      .sort((a, b) => compareFrameAnchorRoles(a.anchor, b.anchor))
      .map((item) => item.node)
      .filter((img) => {
        if (placedImages.has(img.id)) return false;
        placedImages.add(img.id);
        return true;
      });
    linkedImagesByShot.set(shotNode.id, linkedImages);
    if (linkedImages.length > maxKeyframes) {
      maxKeyframes = linkedImages.length;
    }
  });

  const shotX =
    IMAGE_X + (maxKeyframes - 1) * IMAGE_COL_STEP + IMAGE_TO_SHOT_OFFSET;
  const videoX = shotX + SHOT_TO_VIDEO_OFFSET;

  let nextRowY = START_Y;
  shotNodes.forEach((shotNode) => {
    const linkedImages = linkedImagesByShot.get(shotNode.id) ?? [];
    const linkedVideos = edges
      .filter((e) => e.source === shotNode.id)
      .map((e) => byId.get(e.target))
      .filter((n): n is StoryFlowNode => n?.type === "video" && !placedVideos.has(n.id));

    const shotH = resolveNodeHeight(shotNode, shotInfoById, aspectRatio);
    const maxImgH = linkedImages.reduce(
      (max, img) =>
        Math.max(max, resolveNodeHeight(img, shotInfoById, aspectRatio)),
      0
    );
    const maxVidH = linkedVideos.reduce(
      (max, vid) =>
        Math.max(max, resolveNodeHeight(vid, shotInfoById, aspectRatio)),
      0
    );
    const rowH = Math.max(shotH, maxImgH, maxVidH);
    const centerY = nextRowY + rowH / 2;

    positions.set(shotNode.id, {
      x: shotX,
      y: Math.round(centerY - shotH / 2),
    });

    linkedImages.forEach((img, imgIdx) => {
      const imgH = resolveNodeHeight(img, shotInfoById, aspectRatio);
      const x =
        shotX -
        IMAGE_TO_SHOT_OFFSET -
        (linkedImages.length - 1 - imgIdx) * IMAGE_COL_STEP;
      positions.set(img.id, { x, y: Math.round(centerY - imgH / 2) });
    });

    linkedVideos.forEach((vid, vidIdx) => {
      placedVideos.add(vid.id);
      const vidH = resolveNodeHeight(vid, shotInfoById, aspectRatio);
      positions.set(vid.id, {
        x: videoX,
        y: Math.round(centerY - vidH / 2) + vidIdx * 24,
      });
    });

    nextRowY += rowH + ROW_GAP;
  });

  // Place any standalone image/video nodes neatly below the last shot row.
  let extraY = nextRowY;
  for (const n of nodes) {
    if (positions.has(n.id)) continue;
    const x = n.type === "image" ? IMAGE_X : n.type === "video" ? videoX : shotX;
    positions.set(n.id, { x, y: extraY });
    extraY += resolveNodeHeight(n, shotInfoById) + ROW_GAP;
  }

  return nodes.map((n) => {
    const pos = positions.get(n.id);
    return pos ? { ...n, position: pos } : n;
  });
}

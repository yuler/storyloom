import type {
  EpisodeStoryboard,
  Shot,
  StoryboardShotPlan,
} from "@storyloom/shared";
import type { Edge } from "@xyflow/react";
import type { StoryFlowNode } from "@/types/canvas";

function makeId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export interface SyncedShotPair {
  plan: StoryboardShotPlan;
  shot: Shot;
}

export interface BuildStoryboardCanvasSyncArgs {
  mode: "replace" | "append";
  storyboard: EpisodeStoryboard;
  pairs: SyncedShotPair[];
  existingNodes: StoryFlowNode[];
  existingEdges: Edge[];
}

export interface StoryboardCanvasSyncResult {
  nodes: StoryFlowNode[];
  edges: Edge[];
}

const CHAR_X = 60;
const IMAGE_X = 380;
const SHOT_X = 700;
const VIDEO_X = 1040;
const ROW_HEIGHT = 270;
const START_Y = 80;

/**
 * Lay out character, keyframe image, shot, and video nodes for a storyboard sync.
 */
export function buildStoryboardCanvasSync({
  mode,
  storyboard,
  pairs,
  existingNodes,
  existingEdges,
}: BuildStoryboardCanvasSyncArgs): StoryboardCanvasSyncResult {
  const baseNodes: StoryFlowNode[] = mode === "append" ? [...existingNodes] : [];
  const baseEdges: Edge[] = mode === "append" ? [...existingEdges] : [];

  const maxExistingY = baseNodes.reduce(
    (max, n) => Math.max(max, n.position.y),
    START_Y - ROW_HEIGHT
  );
  const startRowY =
    mode === "append" && baseNodes.length > 0
      ? Math.round(maxExistingY + ROW_HEIGHT)
      : START_Y;

  // Reuse existing character nodes on canvas in append mode.
  const charNodeIdByCharId = new Map<string, string>();
  for (const n of baseNodes) {
    if (n.type === "character" && !charNodeIdByCharId.has(n.data.characterId)) {
      charNodeIdByCharId.set(n.data.characterId, n.id);
    }
  }

  const allCharIds = Array.from(
    new Set([
      ...storyboard.characterIds,
      ...pairs.flatMap((p) => p.plan.characterIds),
    ])
  );

  let nextCharY =
    mode === "append"
      ? baseNodes
          .filter((n) => n.type === "character")
          .reduce((max, n) => Math.max(max, n.position.y + 240), START_Y)
      : START_Y;

  for (const charId of allCharIds) {
    if (charNodeIdByCharId.has(charId)) continue;
    const nodeId = makeId("n_chr");
    const selectedImageId = storyboard.characterImageMap?.[charId];
    baseNodes.push({
      id: nodeId,
      type: "character",
      position: { x: CHAR_X, y: nextCharY },
      data: selectedImageId
        ? { characterId: charId, imageIds: [selectedImageId] }
        : { characterId: charId },
    });
    charNodeIdByCharId.set(charId, nodeId);
    nextCharY += 240;
  }

  pairs.forEach(({ plan, shot }, idx) => {
    const y = startRowY + idx * ROW_HEIGHT;
    const shotNodeId = makeId("n_shot");
    const videoNodeId = makeId("n_vid");

    baseNodes.push({
      id: shotNodeId,
      type: "shot",
      position: { x: SHOT_X, y },
      data: { shotId: shot.id },
    });

    if (
      (plan.mode ?? "i2v") !== "ref2va" &&
      plan.imageAssetId &&
      plan.imageAssetUrl
    ) {
      const imageNodeId = makeId("n_img");
      baseNodes.push({
        id: imageNodeId,
        type: "image",
        position: { x: IMAGE_X, y },
        data: {
          assetId: plan.imageAssetId,
          assetUrl: plan.imageAssetUrl,
          label: `镜 ${plan.order} 首帧：${plan.title}`,
        },
      });
      baseEdges.push({
        id: makeId("e"),
        source: imageNodeId,
        target: shotNodeId,
      });
    }

    for (const charId of plan.characterIds) {
      const charNodeId = charNodeIdByCharId.get(charId);
      if (!charNodeId) continue;
      baseEdges.push({
        id: makeId("e"),
        source: charNodeId,
        target: shotNodeId,
      });
    }

    baseNodes.push({
      id: videoNodeId,
      type: "video",
      position: { x: VIDEO_X, y },
      data: {
        label: `镜 ${plan.order}：${plan.title}`,
      },
    });
    baseEdges.push({
      id: makeId("e"),
      source: shotNodeId,
      target: videoNodeId,
    });
  });

  return { nodes: baseNodes, edges: baseEdges };
}

/**
 * When a storyboard shot's keyframe image is uploaded/replaced after syncing to canvas,
 * update the connected ImageNode or create one and wire ImageNode -> ShotNode.
 */
export function upsertShotImageOnCanvas(args: {
  shotId: string;
  label: string;
  assetId: string;
  assetUrl: string;
  nodes: StoryFlowNode[];
  edges: Edge[];
}): { nodes: StoryFlowNode[]; edges: Edge[]; updated: boolean } {
  const { shotId, label, assetId, assetUrl, nodes, edges } = args;
  const shotNode = nodes.find(
    (n) => n.type === "shot" && n.data.shotId === shotId
  );
  if (!shotNode) {
    return { nodes, edges, updated: false };
  }

  const existingImageEdge = edges.find((e) => {
    if (e.target !== shotNode.id) return false;
    const src = nodes.find((n) => n.id === e.source);
    return src?.type === "image";
  });

  if (existingImageEdge) {
    const nextNodes = nodes.map((n) =>
      n.id === existingImageEdge.source && n.type === "image"
        ? {
            ...n,
            data: { ...n.data, assetId, assetUrl, label },
          }
        : n
    );
    return { nodes: nextNodes, edges, updated: true };
  }

  const imageNodeId = makeId("n_img");
  const newImageNode: StoryFlowNode = {
    id: imageNodeId,
    type: "image",
    position: {
      x: Math.round(shotNode.position.x - 320),
      y: Math.round(shotNode.position.y),
    },
    data: { assetId, assetUrl, label },
  };
  const newEdge: Edge = {
    id: makeId("e"),
    source: imageNodeId,
    target: shotNode.id,
  };

  return {
    nodes: [...nodes, newImageNode],
    edges: [...edges, newEdge],
    updated: true,
  };
}

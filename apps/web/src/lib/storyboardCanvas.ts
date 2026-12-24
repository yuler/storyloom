import {
  buildStoryboardCanvasSync as sharedBuildStoryboardCanvasSync,
  upsertShotImageOnCanvas as sharedUpsertShotImageOnCanvas,
  type CanvasEdge,
  type CanvasNode,
  type EpisodeStoryboard,
  type FrameAnchorRole,
  type Shot,
  type StoryboardShotPlan,
} from "@storyloom/shared";
import type { Edge } from "@xyflow/react";
import type { StoryFlowNode } from "@/types/canvas";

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

export function buildStoryboardCanvasSync(
  args: BuildStoryboardCanvasSyncArgs
): StoryboardCanvasSyncResult {
  const res = sharedBuildStoryboardCanvasSync({
    mode: args.mode,
    storyboard: args.storyboard,
    pairs: args.pairs,
    existingNodes: args.existingNodes as unknown as CanvasNode[],
    existingEdges: args.existingEdges as unknown as CanvasEdge[],
  });
  return {
    nodes: res.nodes as unknown as StoryFlowNode[],
    edges: res.edges as unknown as Edge[],
  };
}

export function upsertShotImageOnCanvas(args: {
  shotId: string;
  label: string;
  assetId: string;
  assetUrl: string;
  frameRole?: FrameAnchorRole;
  framePosition?: number;
  nodes: StoryFlowNode[];
  edges: Edge[];
}): { nodes: StoryFlowNode[]; edges: Edge[]; updated: boolean } {
  const res = sharedUpsertShotImageOnCanvas({
    shotId: args.shotId,
    label: args.label,
    assetId: args.assetId,
    assetUrl: args.assetUrl,
    frameRole: args.frameRole,
    framePosition: args.framePosition,
    nodes: args.nodes as unknown as CanvasNode[],
    edges: args.edges as unknown as CanvasEdge[],
  });
  return {
    nodes: res.nodes as unknown as StoryFlowNode[],
    edges: res.edges as unknown as Edge[],
    updated: res.updated,
  };
}

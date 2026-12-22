import { z } from "zod";
import { resolveCharacterStyling } from "./character";
import type {
  CanvasEdge,
  CanvasNode,
  EpisodeStoryboard,
  ProjectCastMember,
  Shot,
  StoryboardShotPlan,
} from "./schemas";
import {
  getShotPortraitOverrides,
  type StoryboardCharacterLike,
} from "./storyboard";

export const SyncStoryboardModeSchema = z.enum(["replace", "append"]);
export type SyncStoryboardMode = z.infer<typeof SyncStoryboardModeSchema>;

export const SyncStoryboardRequestSchema = z.object({
  mode: SyncStoryboardModeSchema.default("replace"),
});
export type SyncStoryboardRequest = z.infer<typeof SyncStoryboardRequestSchema>;

export const DataChangedResourceSchema = z.enum([
  "projects",
  "episodes",
  "characters",
  "shots",
  "generations",
  "assets",
]);
export type DataChangedResource = z.infer<typeof DataChangedResourceSchema>;

export const DataChangedEventSchema = z.object({
  resources: z.array(DataChangedResourceSchema),
  episodeId: z.string().optional(),
  projectId: z.string().optional(),
  characterId: z.string().optional(),
  at: z.string(),
});
export type DataChangedEvent = z.infer<typeof DataChangedEventSchema>;

function makeId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export interface SyncedShotPair {
  plan: StoryboardShotPlan;
  shot: Pick<Shot, "id">;
}

export interface BuildStoryboardCanvasSyncArgs<
  TNode extends CanvasNode = CanvasNode,
  TEdge extends CanvasEdge = CanvasEdge,
> {
  mode: SyncStoryboardMode;
  storyboard: EpisodeStoryboard;
  pairs: SyncedShotPair[];
  existingNodes: TNode[];
  existingEdges: TEdge[];
  /**
   * Put each new row at the slot of its storyboard order (`order` 1 = first row)
   * when that slot is free, so inserted shots land back in sequence. Otherwise
   * (or when the slot is taken) the row goes below the existing nodes.
   */
  placeByOrder?: boolean;
  charactersById?: ReadonlyMap<string, StoryboardCharacterLike>;
  projectCast?: readonly ProjectCastMember[];
}

export interface StoryboardCanvasSyncResult<
  TNode extends CanvasNode = CanvasNode,
  TEdge extends CanvasEdge = CanvasEdge,
> {
  nodes: TNode[];
  edges: TEdge[];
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
export function buildStoryboardCanvasSync<
  TNode extends CanvasNode = CanvasNode,
  TEdge extends CanvasEdge = CanvasEdge,
>({
  mode,
  storyboard,
  pairs,
  existingNodes,
  existingEdges,
  placeByOrder = false,
  charactersById,
  projectCast,
}: BuildStoryboardCanvasSyncArgs<TNode, TEdge>): StoryboardCanvasSyncResult<
  TNode,
  TEdge
> {
  const baseNodes: CanvasNode[] = mode === "append" ? [...existingNodes] : [];
  const baseEdges: CanvasEdge[] = mode === "append" ? [...existingEdges] : [];

  const maxExistingY = baseNodes.reduce(
    (max, n) => Math.max(max, n.position.y),
    START_Y - ROW_HEIGHT
  );
  const startRowY =
    mode === "append" && baseNodes.length > 0
      ? Math.round(maxExistingY + ROW_HEIGHT)
      : START_Y;

  const castByCharId = new Map(
    (projectCast ?? []).map((m) => [m.characterId, m])
  );

  const resolveRefImageId = (
    charId: string,
    shotPortraitImageId?: string | null
  ): string | null => {
    const character = charactersById?.get(charId);
    if (character) {
      const resolved = resolveCharacterStyling(character, {
        projectCast: castByCharId.get(charId),
        episodeStyling: storyboard.characterStylingMap?.[charId],
        legacyImageId: storyboard.characterImageMap?.[charId],
        shotPortraitImageId,
      });
      return resolved.ref2vaImage?.id ?? null;
    }
    return (
      shotPortraitImageId ??
      storyboard.characterStylingMap?.[charId]?.portraitImageId ??
      storyboard.characterStylingMap?.[charId]?.outfitImageId ??
      castByCharId.get(charId)?.portraitImageId ??
      castByCharId.get(charId)?.outfitImageId ??
      storyboard.characterImageMap?.[charId] ??
      null
    );
  };

  // Reuse existing character nodes on canvas in append mode when both characterId and image match.
  const charNodeIdByKey = new Map<string, string>();
  for (const n of baseNodes) {
    if (n.type !== "character" || typeof n.data.characterId !== "string") {
      continue;
    }
    const cid = n.data.characterId;
    const existingImgId =
      Array.isArray(n.data.imageIds) && typeof n.data.imageIds[0] === "string"
        ? n.data.imageIds[0]
        : typeof n.data.imageId === "string"
          ? n.data.imageId
          : "";
    const key = `${cid}::${existingImgId}`;
    if (!charNodeIdByKey.has(key)) {
      charNodeIdByKey.set(key, n.id);
    }
  }

  let nextCharY =
    mode === "append"
      ? baseNodes
          .filter((n) => n.type === "character")
          .reduce((max, n) => Math.max(max, n.position.y + 240), START_Y)
      : START_Y;

  const ensureCharNode = (charId: string, imageId: string | null): string => {
    const key = `${charId}::${imageId ?? ""}`;
    const existing = charNodeIdByKey.get(key);
    if (existing) return existing;

    const nodeId = makeId("n_chr");
    baseNodes.push({
      id: nodeId,
      type: "character",
      position: { x: CHAR_X, y: nextCharY },
      data: imageId
        ? { characterId: charId, imageIds: [imageId] }
        : { characterId: charId },
    });
    charNodeIdByKey.set(key, nodeId);
    nextCharY += 240;
    return nodeId;
  };

  const shotReferencedCharIds = new Set(
    pairs.flatMap((p) => p.plan.characterIds)
  );
  for (const charId of storyboard.characterIds) {
    if (!shotReferencedCharIds.has(charId)) {
      ensureCharNode(charId, resolveRefImageId(charId, null));
    }
  }

  const rowTaken = (y: number) =>
    baseNodes.some(
      (n) =>
        (n.type === "shot" || n.type === "video") &&
        Math.abs(n.position.y - y) < ROW_HEIGHT / 2
    );
  let fallbackY = startRowY;

  pairs.forEach(({ plan, shot }) => {
    const slotY = START_Y + (plan.order - 1) * ROW_HEIGHT;
    let y: number;
    if (placeByOrder && !rowTaken(slotY)) {
      y = slotY;
    } else {
      y = fallbackY;
      fallbackY += ROW_HEIGHT;
    }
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

    const shotOverrides = getShotPortraitOverrides(plan);
    for (const charId of plan.characterIds) {
      const overrideId = shotOverrides[charId] ?? null;
      const imageId = resolveRefImageId(charId, overrideId);
      const charNodeId = ensureCharNode(charId, imageId);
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

  return {
    nodes: baseNodes as TNode[],
    edges: baseEdges as TEdge[],
  };
}

/** Shot ids whose canvas video node holds a manually uploaded video asset. */
export function findShotIdsWithManualVideo(
  nodes: ReadonlyArray<CanvasNode>,
  edges: ReadonlyArray<CanvasEdge>
): Set<string> {
  const shotIdByNodeId = new Map<string, string>();
  for (const n of nodes) {
    if (n.type === "shot" && typeof n.data.shotId === "string") {
      shotIdByNodeId.set(n.id, n.data.shotId);
    }
  }
  const videoWithAsset = new Set(
    nodes
      .filter((n) => n.type === "video" && typeof n.data.assetId === "string")
      .map((n) => n.id)
  );
  const out = new Set<string>();
  for (const e of edges) {
    const shotId = shotIdByNodeId.get(e.source);
    if (shotId && videoWithAsset.has(e.target)) out.add(shotId);
  }
  return out;
}

/**
 * Drop the given shots from the canvas along with their video nodes and
 * keyframe images that feed nothing else. Character nodes are kept.
 */
export function removeShotsFromCanvas<
  TNode extends CanvasNode = CanvasNode,
  TEdge extends CanvasEdge = CanvasEdge,
>(args: {
  nodes: TNode[];
  edges: TEdge[];
  shotIds: ReadonlySet<string>;
}): { nodes: TNode[]; edges: TEdge[] } {
  const { nodes, edges, shotIds } = args;
  const removedShotNodes = new Set(
    nodes
      .filter(
        (n) =>
          n.type === "shot" &&
          typeof n.data.shotId === "string" &&
          shotIds.has(n.data.shotId)
      )
      .map((n) => n.id)
  );
  const dropped = new Set(removedShotNodes);
  const typeById = new Map(nodes.map((n) => [n.id, n.type]));

  for (const e of edges) {
    if (removedShotNodes.has(e.source) && typeById.get(e.target) === "video") {
      dropped.add(e.target);
    }
  }
  for (const n of nodes) {
    if (n.type !== "image") continue;
    const targets = edges.filter((e) => e.source === n.id).map((e) => e.target);
    if (targets.length > 0 && targets.every((t) => removedShotNodes.has(t))) {
      dropped.add(n.id);
    }
  }

  return {
    nodes: nodes.filter((n) => !dropped.has(n.id)),
    edges: edges.filter((e) => !dropped.has(e.source) && !dropped.has(e.target)),
  };
}

/**
 * When a storyboard shot's keyframe image is uploaded/replaced after syncing to canvas,
 * update the connected ImageNode or create one and wire ImageNode -> ShotNode.
 */
export function upsertShotImageOnCanvas<
  TNode extends CanvasNode = CanvasNode,
  TEdge extends CanvasEdge = CanvasEdge,
>(args: {
  shotId: string;
  label: string;
  assetId: string;
  assetUrl: string;
  nodes: TNode[];
  edges: TEdge[];
}): { nodes: TNode[]; edges: TEdge[]; updated: boolean } {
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
        ? ({
            ...n,
            data: { ...n.data, assetId, assetUrl, label },
          } as TNode)
        : n
    );
    return { nodes: nextNodes, edges, updated: true };
  }

  const imageNodeId = makeId("n_img");
  const newImageNode: CanvasNode = {
    id: imageNodeId,
    type: "image",
    position: {
      x: Math.round(shotNode.position.x - 320),
      y: Math.round(shotNode.position.y),
    },
    data: { assetId, assetUrl, label },
  };
  const newEdge: CanvasEdge = {
    id: makeId("e"),
    source: imageNodeId,
    target: shotNode.id,
  };

  return {
    nodes: [...nodes, newImageNode as TNode],
    edges: [...edges, newEdge as TEdge],
    updated: true,
  };
}

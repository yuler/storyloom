import { z } from "zod";
import { resolveCharacterStyling } from "./character";
import {
  compareFrameAnchorRoles,
  normalizeShotKeyframePrompts,
  resolveShotKeyframes,
} from "./keyframes";
import {
  clampMiddleFramePosition,
  formatFrameAnchorLabel,
  readImageEdgeAnchor,
  type CanvasEdge,
  type CanvasNode,
  type EpisodeStoryboard,
  type FrameAnchorRole,
  type ProjectCastMember,
  type Shot,
  type StoryboardShotKeyframe,
  type StoryboardShotPlan,
} from "./schemas";
import {
  framesToDurationSec,
  getShotPortraitOverrides,
  stripShotOrderPrefix,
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
  shotId: z.string().optional(),
  clientId: z.string().optional(),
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
const IMAGE_COL_STEP = 220;
const IMAGE_TO_SHOT_OFFSET = 320;
const SHOT_TO_VIDEO_OFFSET = 340;
const SHOT_X = IMAGE_X + IMAGE_TO_SHOT_OFFSET;
const VIDEO_X = SHOT_X + SHOT_TO_VIDEO_OFFSET;
const ROW_HEIGHT = 270;
const START_Y = 80;

function keyframeImageX(shotX: number, index: number, total: number): number {
  return Math.round(
    shotX -
      IMAGE_TO_SHOT_OFFSET -
      (Math.max(1, total) - 1 - index) * IMAGE_COL_STEP
  );
}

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
      // No shot override -> omit imageIds so the node dynamically inherits episode/project styling.
      ensureCharNode(charId, null);
    }
  }

  const rowTaken = (y: number) =>
    baseNodes.some(
      (n) =>
        (n.type === "shot" || n.type === "video") &&
        Math.abs(n.position.y - y) < ROW_HEIGHT / 2
    );
  const maxKeyframes = pairs.reduce((max, { plan }) => {
    const count =
      (plan.mode ?? "i2v") !== "ref2va" ? resolveShotKeyframes(plan).length : 0;
    return Math.max(max, count);
  }, 1);
  const maxExistingShotX =
    mode === "append"
      ? baseNodes
          .filter((n) => n.type === "shot")
          .reduce((max, n) => Math.max(max, n.position.x), SHOT_X)
      : SHOT_X;
  const shotX = Math.max(
    maxExistingShotX,
    IMAGE_X + (maxKeyframes - 1) * IMAGE_COL_STEP + IMAGE_TO_SHOT_OFFSET
  );
  const videoX = shotX + SHOT_TO_VIDEO_OFFSET;
  let fallbackY = startRowY;
  let prevLastImageNode: {
    id: string;
    label: string;
    assetId?: string;
    assetUrl?: string;
  } | null = null;

  pairs.forEach(({ plan, shot }) => {
    const keyframes =
      (plan.mode ?? "i2v") !== "ref2va" ? resolveShotKeyframes(plan) : [];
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
      position: { x: shotX, y },
      data: { shotId: shot.id },
    });

    let currentLastImageNode: typeof prevLastImageNode = null;
    keyframes.forEach((kf, kfIdx) => {
      const hasAsset = Boolean(kf.assetId && kf.assetUrl);
      const isMirror =
        kf.role === "first" &&
        Boolean(plan.continueFromPrev) &&
        prevLastImageNode !== null &&
        !hasAsset;
      const imageNodeId = makeId("n_img");
      const roleLabel = formatFrameAnchorLabel(kf.role, kf.position);
      const label = isMirror
        ? `镜像自 ${prevLastImageNode!.label}`
        : `镜 ${plan.order} ${roleLabel}：${plan.title}`;
      const mirrorAsset =
        isMirror && prevLastImageNode!.assetId && prevLastImageNode!.assetUrl
          ? {
              assetId: prevLastImageNode!.assetId,
              assetUrl: prevLastImageNode!.assetUrl,
            }
          : {};
      baseNodes.push({
        id: imageNodeId,
        type: "image",
        position: {
          x: keyframeImageX(shotX, kfIdx, keyframes.length),
          y,
        },
        data: {
          ...(hasAsset ? { assetId: kf.assetId!, assetUrl: kf.assetUrl! } : mirrorAsset),
          ...(isMirror
            ? {
                mirrorOfNodeId: prevLastImageNode!.id,
                mirrorOfLabel: prevLastImageNode!.label,
              }
            : {}),
          label,
        },
      });
      baseEdges.push({
        id: makeId("e"),
        source: imageNodeId,
        target: shotNodeId,
        data:
          kf.role === "middle"
            ? {
                frameRole: "middle",
                framePosition: clampMiddleFramePosition(kf.position, 50),
              }
            : { frameRole: kf.role },
      });
      if (kf.role === "last") {
        currentLastImageNode = {
          id: imageNodeId,
          label: `镜 ${plan.order} 尾帧`,
          ...(hasAsset ? { assetId: kf.assetId!, assetUrl: kf.assetUrl! } : {}),
        };
      }
    });
    prevLastImageNode = currentLastImageNode;

    const shotOverrides = getShotPortraitOverrides(plan);
    for (const charId of plan.characterIds) {
      const overrideId = shotOverrides[charId] ?? null;
      const defaultImageId = resolveRefImageId(charId, null);
      const overrideImageId = overrideId
        ? resolveRefImageId(charId, overrideId)
        : null;
      const explicitImageId =
        overrideImageId && overrideImageId !== defaultImageId
          ? overrideImageId
          : null;
      const charNodeId = ensureCharNode(charId, explicitImageId);
      baseEdges.push({
        id: makeId("e"),
        source: charNodeId,
        target: shotNodeId,
      });
    }

    baseNodes.push({
      id: videoNodeId,
      type: "video",
      position: { x: videoX, y },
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
 * update the connected ImageNode for that `frameRole` (default `"first"`) or create one
 * and wire ImageNode -> ShotNode with the appropriate frame anchor metadata.
 */
export function upsertShotImageOnCanvas<
  TNode extends CanvasNode = CanvasNode,
  TEdge extends CanvasEdge = CanvasEdge,
>(args: {
  shotId: string;
  label: string;
  assetId: string;
  assetUrl: string;
  frameRole?: FrameAnchorRole;
  framePosition?: number;
  nodes: TNode[];
  edges: TEdge[];
}): { nodes: TNode[]; edges: TEdge[]; updated: boolean } {
  const {
    shotId,
    label,
    assetId,
    assetUrl,
    frameRole = "first",
    framePosition,
    nodes,
    edges,
  } = args;
  const shotNode = nodes.find(
    (n) => n.type === "shot" && n.data.shotId === shotId
  );
  if (!shotNode) {
    return { nodes, edges, updated: false };
  }

  const imageEdges = edges.filter((e) => {
    if (e.target !== shotNode.id) return false;
    const src = nodes.find((n) => n.id === e.source);
    return src?.type === "image";
  });

  const existingImageEdge = imageEdges.find(
    (e) => readImageEdgeAnchor(e.data).role === frameRole
  );
  const nextEdgeData: Record<string, unknown> =
    frameRole === "middle"
      ? {
          frameRole: "middle",
          framePosition: clampMiddleFramePosition(framePosition, 50),
        }
      : { frameRole };

  if (existingImageEdge) {
    const targetNode = nodes.find(
      (n) => n.id === existingImageEdge.source && n.type === "image"
    );
    const mirrorRootId =
      targetNode && targetNode.type === "image"
        ? (typeof targetNode.data.mirrorOfNodeId === "string"
            ? targetNode.data.mirrorOfNodeId
            : targetNode.id)
        : null;
    const nextNodes = nodes.map((n) => {
      if (n.id === existingImageEdge.source && n.type === "image") {
        return {
          ...n,
          data: { ...n.data, assetId, assetUrl, label },
        } as TNode;
      }
      if (
        mirrorRootId &&
        n.type === "image" &&
        (n.id === mirrorRootId || n.data.mirrorOfNodeId === mirrorRootId)
      ) {
        return {
          ...n,
          data: { ...n.data, assetId, assetUrl },
        } as TNode;
      }
      return n;
    });
    const nextEdges = edges.map((e) =>
      e.id === existingImageEdge.id
        ? ({ ...e, data: { ...(e.data ?? {}), ...nextEdgeData } } as TEdge)
        : e
    );
    return { nodes: nextNodes, edges: nextEdges, updated: true };
  }

  const imageNodeId = makeId("n_img");
  const newEdge: CanvasEdge = {
    id: makeId("e"),
    source: imageNodeId,
    target: shotNode.id,
    data: nextEdgeData,
  };
  const orderedEdges = [...imageEdges, newEdge].sort((a, b) =>
    compareFrameAnchorRoles(
      readImageEdgeAnchor(a.data),
      readImageEdgeAnchor(b.data)
    )
  );
  const posByImageId = new Map<string, { x: number; y: number }>();
  const rowY = Math.round(shotNode.position.y);
  orderedEdges.forEach((edge, idx) => {
    posByImageId.set(edge.source, {
      x: keyframeImageX(shotNode.position.x, idx, orderedEdges.length),
      y: rowY,
    });
  });

  const newImageNode: CanvasNode = {
    id: imageNodeId,
    type: "image",
    position: posByImageId.get(imageNodeId) ?? {
      x: keyframeImageX(shotNode.position.x, 0, 1),
      y: rowY,
    },
    data: { assetId, assetUrl, label },
  };

  const nextNodes = nodes.map((n) => {
    const pos = n.type === "image" ? posByImageId.get(n.id) : undefined;
    return pos ? ({ ...n, position: pos } as TNode) : n;
  });

  return {
    nodes: [...nextNodes, newImageNode as TNode],
    edges: [...edges, newEdge as TEdge],
    updated: true,
  };
}

/**
 * Ensure every non-ref2va shot node on the canvas has a connected ImageNode for
 * each of its expected keyframe roles, creating placeholder ImageNodes where
 * no image has been uploaded yet.
 */
export function ensureShotKeyframePlaceholders<
  TNode extends CanvasNode = CanvasNode,
  TEdge extends CanvasEdge = CanvasEdge,
>(args: {
  shots: ReadonlyArray<
    Pick<
      Shot,
      "id" | "name" | "mode" | "imagePrompt" | "keyframePrompts" | "sortOrder" | "createdAt"
    >
  >;
  nodes: TNode[];
  edges: TEdge[];
}): { nodes: TNode[]; edges: TEdge[]; updated: boolean } {
  const { shots, nodes, edges } = args;
  const sortedShots = [...shots].sort(
    (a, b) =>
      (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
      a.createdAt.localeCompare(b.createdAt)
  );
  const shotMetaById = new Map(
    sortedShots.map((shot, idx) => [shot.id, { shot, order: idx + 1 }])
  );

  const nodeById = new Map<string, CanvasNode>(nodes.map((n) => [n.id, n]));
  const existingNodeIds = new Set(nodes.map((n) => n.id));
  const existingEdgeIds = new Set(edges.map((e) => e.id));
  const nextNodes: CanvasNode[] = [...nodes];
  const nextEdges: CanvasEdge[] = [...edges];
  let updated = false;

  for (const shotNode of nodes) {
    if (shotNode.type !== "shot" || typeof shotNode.data.shotId !== "string") {
      continue;
    }
    const meta = shotMetaById.get(shotNode.data.shotId);
    if (!meta || meta.shot.mode === "ref2va") continue;

    const expectedKeyframes = normalizeShotKeyframePrompts({
      imagePrompt: meta.shot.imagePrompt ?? "",
      keyframePrompts: meta.shot.keyframePrompts,
      mode: meta.shot.mode,
    });

    const existingImageEdges = nextEdges.filter((e) => {
      if (e.target !== shotNode.id) return false;
      const src = nodeById.get(e.source);
      return src?.type === "image";
    });
    const existingRoles = new Set(
      existingImageEdges.map((e) => readImageEdgeAnchor(e.data).role)
    );

    const shotImageEdges: CanvasEdge[] = [...existingImageEdges];
    const title = stripShotOrderPrefix(meta.shot.name);
    let shotAdded = false;

    for (const kf of expectedKeyframes) {
      if (existingRoles.has(kf.role)) continue;
      const baseNodeId = `n_img_ph_${meta.shot.id}_${kf.role}`;
      const imageNodeId = existingNodeIds.has(baseNodeId)
        ? makeId("n_img")
        : baseNodeId;
      existingNodeIds.add(imageNodeId);

      const baseEdgeId = `e_img_ph_${meta.shot.id}_${kf.role}`;
      const edgeId = existingEdgeIds.has(baseEdgeId) ? makeId("e") : baseEdgeId;
      existingEdgeIds.add(edgeId);

      const roleLabel = formatFrameAnchorLabel(kf.role, kf.position);
      const placeholderNode: CanvasNode = {
        id: imageNodeId,
        type: "image",
        position: {
          x: keyframeImageX(shotNode.position.x, 0, 1),
          y: Math.round(shotNode.position.y),
        },
        data: {
          label: `镜 ${meta.order} ${roleLabel}：${title}`,
        },
      };
      const edge: CanvasEdge = {
        id: edgeId,
        source: imageNodeId,
        target: shotNode.id,
        data:
          kf.role === "middle"
            ? {
                frameRole: "middle",
                framePosition: clampMiddleFramePosition(kf.position, 50),
              }
            : { frameRole: kf.role },
      };

      nextNodes.push(placeholderNode);
      nodeById.set(imageNodeId, placeholderNode);
      nextEdges.push(edge);
      shotImageEdges.push(edge);
      existingRoles.add(kf.role);
      shotAdded = true;
      updated = true;
    }

    if (shotAdded) {
      const orderedEdges = [...shotImageEdges].sort((a, b) =>
        compareFrameAnchorRoles(
          readImageEdgeAnchor(a.data),
          readImageEdgeAnchor(b.data)
        )
      );
      const rowY = Math.round(shotNode.position.y);
      orderedEdges.forEach((edge, idx) => {
        const imgNode = nodeById.get(edge.source);
        if (!imgNode || imgNode.type !== "image") return;
        const pos = {
          x: keyframeImageX(shotNode.position.x, idx, orderedEdges.length),
          y: rowY,
        };
        const nodeIdx = nextNodes.findIndex((n) => n.id === imgNode.id);
        if (nodeIdx >= 0) {
          const moved = { ...nextNodes[nodeIdx], position: pos };
          nextNodes[nodeIdx] = moved;
          nodeById.set(imgNode.id, moved);
        }
      });
    }
  }

  return {
    nodes: (updated ? nextNodes : nodes) as TNode[],
    edges: (updated ? nextEdges : edges) as TEdge[],
    updated,
  };
}

/**
 * Clear uploaded image asset data from a shot's keyframe ImageNode(s) while
 * keeping the placeholder node and its edge wired to the shot.
 */
export function clearShotImageOnCanvas<
  TNode extends CanvasNode = CanvasNode,
  TEdge extends CanvasEdge = CanvasEdge,
>(args: {
  shotId: string;
  frameRole?: FrameAnchorRole;
  nodes: TNode[];
  edges: TEdge[];
}): { nodes: TNode[]; edges: TEdge[]; updated: boolean } {
  const { shotId, frameRole, nodes, edges } = args;
  const shotNode = nodes.find(
    (n) => n.type === "shot" && n.data.shotId === shotId
  );
  if (!shotNode) return { nodes, edges, updated: false };

  const imageNodeIds = new Set(
    nodes.filter((n) => n.type === "image").map((n) => n.id)
  );
  const targetImageIds = new Set(
    edges
      .filter(
        (e) =>
          e.target === shotNode.id &&
          imageNodeIds.has(e.source) &&
          (!frameRole || readImageEdgeAnchor(e.data).role === frameRole)
      )
      .map((e) => e.source)
  );
  if (targetImageIds.size === 0) return { nodes, edges, updated: false };

  const affectedMirrorRoots = new Set<string>();
  for (const n of nodes) {
    if (n.type === "image" && targetImageIds.has(n.id)) {
      affectedMirrorRoots.add(
        typeof n.data.mirrorOfNodeId === "string"
          ? n.data.mirrorOfNodeId
          : n.id
      );
    }
  }

  let updated = false;
  const nextNodes = nodes.map((n) => {
    if (n.type !== "image") return n;
    const isTarget =
      targetImageIds.has(n.id) ||
      affectedMirrorRoots.has(n.id) ||
      (typeof n.data.mirrorOfNodeId === "string" &&
        affectedMirrorRoots.has(n.data.mirrorOfNodeId));
    if (!isTarget) return n;
    if (
      n.data.assetId === undefined &&
      n.data.assetUrl === undefined &&
      n.data.filename === undefined
    ) {
      return n;
    }
    updated = true;
    const nextData = { ...n.data };
    delete nextData.assetId;
    delete nextData.assetUrl;
    delete nextData.filename;
    return { ...n, data: nextData } as TNode;
  });

  return { nodes: updated ? nextNodes : nodes, edges, updated };
}

/**
 * Disconnect keyframe image(s) from a shot node and drop image nodes if no other shot uses them.
 * When `frameRole` is specified, only disconnects edges matching that role.
 */
export function removeShotImageFromCanvas<
  TNode extends CanvasNode = CanvasNode,
  TEdge extends CanvasEdge = CanvasEdge,
>(args: {
  shotId: string;
  frameRole?: FrameAnchorRole;
  nodes: TNode[];
  edges: TEdge[];
}): { nodes: TNode[]; edges: TEdge[]; updated: boolean } {
  const { shotId, frameRole, nodes, edges } = args;
  const shotNode = nodes.find(
    (n) => n.type === "shot" && n.data.shotId === shotId
  );
  if (!shotNode) return { nodes, edges, updated: false };

  const imageNodeIds = new Set(
    nodes.filter((n) => n.type === "image").map((n) => n.id)
  );
  const removedEdges = edges.filter(
    (e) =>
      e.target === shotNode.id &&
      imageNodeIds.has(e.source) &&
      (!frameRole || readImageEdgeAnchor(e.data).role === frameRole)
  );
  if (removedEdges.length === 0) return { nodes, edges, updated: false };

  const removedEdgeIds = new Set(removedEdges.map((e) => e.id));
  const nextEdges = edges.filter((e) => !removedEdgeIds.has(e.id));
  const candidateImages = new Set(removedEdges.map((e) => e.source));
  const droppedImages = new Set<string>();
  for (const imgId of candidateImages) {
    if (!nextEdges.some((e) => e.source === imgId)) {
      droppedImages.add(imgId);
    }
  }
  const nextNodes =
    droppedImages.size > 0
      ? nodes.filter((n) => !droppedImages.has(n.id))
      : nodes;

  return { nodes: nextNodes, edges: nextEdges, updated: true };
}

/**
 * Append a new shot node and its paired video node onto the canvas below existing shots.
 */
export function addShotToCanvas<
  TNode extends CanvasNode = CanvasNode,
  TEdge extends CanvasEdge = CanvasEdge,
>(args: {
  shotId: string;
  label: string;
  nodes: TNode[];
  edges: TEdge[];
}): { nodes: TNode[]; edges: TEdge[]; shotNodeId: string } {
  const { shotId, label, nodes, edges } = args;
  const existing = nodes.find(
    (n) => n.type === "shot" && n.data.shotId === shotId
  );
  if (existing) {
    return { nodes, edges, shotNodeId: existing.id };
  }

  const maxY = nodes
    .filter((n) => n.type === "shot" || n.type === "video")
    .reduce((max, n) => Math.max(max, n.position.y), START_Y - ROW_HEIGHT);
  const y = Math.round(maxY + ROW_HEIGHT);

  const shotNodeId = makeId("n_shot");
  const videoNodeId = makeId("n_vid");

  const shotNode: CanvasNode = {
    id: shotNodeId,
    type: "shot",
    position: { x: SHOT_X, y },
    data: { shotId },
  };
  const videoNode: CanvasNode = {
    id: videoNodeId,
    type: "video",
    position: { x: VIDEO_X, y },
    data: { label },
  };
  const edge: CanvasEdge = {
    id: makeId("e"),
    source: shotNodeId,
    target: videoNodeId,
  };

  return {
    nodes: [...nodes, shotNode as TNode, videoNode as TNode],
    edges: [...edges, edge as TEdge],
    shotNodeId,
  };
}

/**
 * Rewire a shot's incoming character->shot edges on the canvas to match the given
 * characterIds and optional per-shot portrait overrides.
 * Reuses matching character nodes on the canvas or creates new ones as needed.
 */
export function setShotCharactersOnCanvas<
  TNode extends CanvasNode = CanvasNode,
  TEdge extends CanvasEdge = CanvasEdge,
>(args: {
  shotId: string;
  characterIds: readonly string[];
  portraitOverrides?: Readonly<Record<string, string>>;
  nodes: TNode[];
  edges: TEdge[];
  charactersById?: ReadonlyMap<string, StoryboardCharacterLike>;
  projectCast?: readonly ProjectCastMember[];
  characterStylingMap?: Readonly<Record<string, { portraitImageId?: string | null; outfitImageId?: string | null }>>;
  characterImageMap?: Readonly<Record<string, string>>;
}): { nodes: TNode[]; edges: TEdge[]; updated: boolean } {
  const {
    shotId,
    characterIds,
    portraitOverrides,
    nodes,
    edges,
    charactersById,
    projectCast,
    characterStylingMap,
    characterImageMap,
  } = args;

  const shotNode = nodes.find(
    (n) => n.type === "shot" && n.data.shotId === shotId
  );
  if (!shotNode) return { nodes, edges, updated: false };

  const castByCharId = new Map(
    (projectCast ?? []).map((m) => [m.characterId, m])
  );

  const resolveImageId = (charId: string): string | null => {
    const overrideId = portraitOverrides?.[charId] ?? null;
    const character = charactersById?.get(charId);
    if (character) {
      const resolved = resolveCharacterStyling(character, {
        projectCast: castByCharId.get(charId),
        episodeStyling: characterStylingMap?.[charId],
        legacyImageId: characterImageMap?.[charId],
        shotPortraitImageId: overrideId,
      });
      return resolved.ref2vaImage?.id ?? null;
    }
    return (
      overrideId ??
      characterStylingMap?.[charId]?.portraitImageId ??
      characterStylingMap?.[charId]?.outfitImageId ??
      castByCharId.get(charId)?.portraitImageId ??
      castByCharId.get(charId)?.outfitImageId ??
      characterImageMap?.[charId] ??
      null
    );
  };

  const charNodeIdByKey = new Map<string, string>();
  const charNodeIds = new Set<string>();
  for (const n of nodes) {
    if (n.type !== "character" || typeof n.data.characterId !== "string") {
      continue;
    }
    charNodeIds.add(n.id);
    const imgId =
      Array.isArray(n.data.imageIds) && typeof n.data.imageIds[0] === "string"
        ? n.data.imageIds[0]
        : typeof n.data.imageId === "string"
          ? n.data.imageId
          : "";
    const key = `${n.data.characterId}::${imgId}`;
    if (!charNodeIdByKey.has(key)) {
      charNodeIdByKey.set(key, n.id);
    }
  }

  let nextCharY = nodes
    .filter((n) => n.type === "character")
    .reduce((max, n) => Math.max(max, n.position.y + 240), START_Y);

  const nextNodes: CanvasNode[] = [...nodes];
  const nextEdges: CanvasEdge[] = edges.filter(
    (e) => !(e.target === shotNode.id && charNodeIds.has(e.source))
  );

  const seenCharIds = new Set<string>();
  for (const charId of characterIds) {
    if (seenCharIds.has(charId)) continue;
    seenCharIds.add(charId);
    const overrideId = portraitOverrides?.[charId] ?? null;
    const defaultImageId = resolveImageId(charId);
    const explicitImageId =
      overrideId && defaultImageId && overrideId === defaultImageId
        ? defaultImageId
        : null;
    const key = `${charId}::${explicitImageId ?? ""}`;
    let charNodeId = charNodeIdByKey.get(key);
    if (!charNodeId) {
      charNodeId = makeId("n_chr");
      nextNodes.push({
        id: charNodeId,
        type: "character",
        position: { x: CHAR_X, y: nextCharY },
        data: explicitImageId
          ? { characterId: charId, imageIds: [explicitImageId] }
          : { characterId: charId },
      });
      charNodeIdByKey.set(key, charNodeId);
      nextCharY += 240;
    }
    nextEdges.push({
      id: makeId("e"),
      source: charNodeId,
      target: shotNode.id,
    });
  }

  return {
    nodes: nextNodes as TNode[],
    edges: nextEdges as TEdge[],
    updated: true,
  };
}

/**
 * Update all canvas character nodes for `characterId` to use the single resolved
 * `portraitImageId`, merging any duplicate character nodes for that character
 * into one node and rewiring edges.
 */
export function syncCharacterStylingOnCanvas<
  TNode extends CanvasNode = CanvasNode,
  TEdge extends CanvasEdge = CanvasEdge,
>(args: {
  characterId: string;
  portraitImageId: string | null;
  nodes: TNode[];
  edges: TEdge[];
}): { nodes: TNode[]; edges: TEdge[]; updated: boolean } {
  const { characterId, portraitImageId, nodes, edges } = args;
  const matchingNodes = nodes.filter(
    (n) => n.type === "character" && n.data.characterId === characterId
  );
  if (matchingNodes.length === 0) {
    return { nodes, edges, updated: false };
  }

  const primaryNode = matchingNodes[0];
  const duplicateIds = new Set(matchingNodes.slice(1).map((n) => n.id));
  const nextImageIds = portraitImageId ? [portraitImageId] : undefined;

  let changed = duplicateIds.size > 0;
  const nextNodes: CanvasNode[] = [];
  for (const n of nodes) {
    if (duplicateIds.has(n.id)) continue;
    if (n.id === primaryNode.id) {
      const curIds = Array.isArray(n.data.imageIds) ? n.data.imageIds : [];
      const curSingle =
        typeof n.data.imageId === "string" ? n.data.imageId : null;
      const same =
        curSingle === null &&
        ((!nextImageIds && curIds.length === 0) ||
          (nextImageIds !== undefined &&
            curIds.length === 1 &&
            curIds[0] === nextImageIds[0]));
      if (!same) {
        changed = true;
        const nextData: Record<string, unknown> = { ...n.data };
        delete nextData.imageId;
        if (nextImageIds) {
          nextData.imageIds = nextImageIds;
        } else {
          delete nextData.imageIds;
        }
        nextNodes.push({ ...n, data: nextData });
        continue;
      }
    }
    nextNodes.push(n);
  }

  let nextEdges: CanvasEdge[] = edges;
  if (duplicateIds.size > 0) {
    const seenEdgeKeys = new Set<string>();
    const deduped: CanvasEdge[] = [];
    for (const e of edges) {
      const source = duplicateIds.has(e.source) ? primaryNode.id : e.source;
      const key = `${source}->${e.target}`;
      if (seenEdgeKeys.has(key)) continue;
      seenEdgeKeys.add(key);
      deduped.push(source === e.source ? e : { ...e, source });
    }
    nextEdges = deduped;
  }

  return {
    nodes: nextNodes as TNode[],
    edges: nextEdges as TEdge[],
    updated: changed,
  };
}

/**
 * Derive StoryboardShotPlan[] directly from the single source of truth:
 * Shot rows (ordered by sortOrder) + Canvas edges (image->shot and character->shot).
 */
export function deriveShotPlansFromEpisode(args: {
  shots: ReadonlyArray<Shot>;
  nodes: ReadonlyArray<CanvasNode>;
  edges: ReadonlyArray<CanvasEdge>;
  fps: number;
  charactersById?: ReadonlyMap<string, StoryboardCharacterLike>;
  projectCast?: readonly ProjectCastMember[];
  characterStylingMap?: Readonly<Record<string, { portraitImageId?: string | null; outfitImageId?: string | null }>>;
  characterImageMap?: Readonly<Record<string, string>>;
}): StoryboardShotPlan[] {
  const { shots, nodes, edges, fps } = args;

  const nodeById = new Map<string, CanvasNode>(nodes.map((n) => [n.id, n]));
  const shotNodeByShotId = new Map<string, CanvasNode>();
  for (const n of nodes) {
    if (n.type === "shot" && typeof n.data.shotId === "string") {
      shotNodeByShotId.set(n.data.shotId, n);
    }
  }

  const sortedShots = [...shots].sort(
    (a, b) =>
      (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
      a.createdAt.localeCompare(b.createdAt)
  );

  return sortedShots.map((shot, idx) => {
    const shotNode = shotNodeByShotId.get(shot.id);
    const mode = shot.mode === "ref2va" ? "ref2va" : "i2v";
    const characterIds: string[] = [];
    const canvasImageByRole = new Map<
      FrameAnchorRole,
      {
        role: FrameAnchorRole;
        position?: number;
        assetId: string | null;
        assetUrl: string | null;
        edgeId: string;
      }
    >();

    if (shotNode) {
      for (const e of edges) {
        if (e.target !== shotNode.id) continue;
        const src = nodeById.get(e.source);
        if (!src) continue;
        if (src.type === "image") {
          const mirrorSrc =
            typeof src.data.mirrorOfNodeId === "string"
              ? nodeById.get(src.data.mirrorOfNodeId)
              : undefined;
          const aid =
            typeof src.data.assetId === "string"
              ? src.data.assetId
              : mirrorSrc?.type === "image" &&
                  typeof mirrorSrc.data.assetId === "string"
                ? mirrorSrc.data.assetId
                : null;
          const aurl =
            typeof src.data.assetUrl === "string"
              ? src.data.assetUrl
              : mirrorSrc?.type === "image" &&
                  typeof mirrorSrc.data.assetUrl === "string"
                ? mirrorSrc.data.assetUrl
                : aid
                  ? `/api/assets/${aid}/file`
                  : null;
          if (aid || aurl) {
            const anchor = readImageEdgeAnchor(e.data);
            if (!canvasImageByRole.has(anchor.role)) {
              canvasImageByRole.set(anchor.role, {
                role: anchor.role,
                ...(anchor.role === "middle" ? { position: anchor.position } : {}),
                assetId: aid,
                assetUrl: aurl,
                edgeId: e.id,
              });
            }
          }
        } else if (
          src.type === "character" &&
          typeof src.data.characterId === "string"
        ) {
          const charId = src.data.characterId;
          if (!characterIds.includes(charId)) {
            characterIds.push(charId);
          }
        }
      }
    }

    const promptKeyframes = normalizeShotKeyframePrompts({
      imagePrompt: shot.imagePrompt ?? "",
      keyframePrompts: shot.keyframePrompts,
      mode,
    });
    const mergedByRole = new Map<FrameAnchorRole, StoryboardShotKeyframe>();
    for (const kp of promptKeyframes) {
      const bound = canvasImageByRole.get(kp.role);
      mergedByRole.set(kp.role, {
        role: kp.role,
        ...(kp.role === "middle"
          ? { position: bound?.position ?? kp.position ?? 50 }
          : {}),
        prompt: kp.prompt,
        assetId: bound?.assetId ?? null,
        assetUrl: bound?.assetUrl ?? null,
        edgeId: bound?.edgeId ?? null,
      });
    }
    if (mode !== "ref2va") {
      for (const [role, bound] of canvasImageByRole) {
        if (mergedByRole.has(role)) continue;
        mergedByRole.set(role, {
          role,
          ...(role === "middle" ? { position: bound.position ?? 50 } : {}),
          prompt: "",
          assetId: bound.assetId,
          assetUrl: bound.assetUrl,
          edgeId: bound.edgeId,
        });
      }
    }

    const keyframes = Array.from(mergedByRole.values()).sort(
      compareFrameAnchorRoles
    );
    const firstFrame =
      keyframes.find((k) => k.role === "first") ?? keyframes[0] ?? null;
    const imageAssetId = firstFrame?.assetId ?? null;
    const imageAssetUrl = firstFrame?.assetUrl ?? null;

    return {
      id: shot.id,
      order: idx + 1,
      title: stripShotOrderPrefix(shot.name),
      durationSec: framesToDurationSec(shot.length, fps),
      mode,
      characterIds,
      projectAssetIds: shot.projectAssetIds ?? [],
      imagePrompt: firstFrame?.prompt ?? shot.imagePrompt ?? "",
      keyframes,
      videoPrompt: shot.prompt ?? "",
      subtitle: shot.subtitle ?? "",
      continueFromPrev: Boolean(shot.continueFromPrev),
      imageAssetId,
      imageAssetUrl,
      syncedShotId: shot.id,
    };
  });
}

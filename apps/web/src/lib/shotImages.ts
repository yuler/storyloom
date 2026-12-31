import {
  readImageEdgeAnchor,
  type Character,
  type FrameAnchorRole,
} from "@storyloom/shared";
import type { StoryFlowNode } from "@/types/canvas";
import {
  resolveNodeImages,
  type ResolveNodeImagesContext,
} from "./characterRefs";

export interface ShotLinkedImage {
  nodeId: string;
  edgeId?: string;
  role: "firstFrame" | "characterRef";
  frameRole?: FrameAnchorRole;
  framePosition?: number;
  label: string;
  assetId?: string;
  assetUrl?: string;
  filename?: string;
}

/** Images wired into a shot: frame images (first -> middle -> last), then character refs. */
export function listShotLinkedImages(
  shotNodeId: string,
  nodes: ReadonlyArray<StoryFlowNode>,
  edges: ReadonlyArray<{
    id?: string;
    source: string;
    target: string;
    data?: Record<string, unknown>;
  }>,
  charactersById: ReadonlyMap<string, Character>,
  characterRefsContext?: ResolveNodeImagesContext
): ShotLinkedImage[] {
  const frames: ShotLinkedImage[] = [];
  const refs: ShotLinkedImage[] = [];

  for (const edge of edges) {
    if (edge.target !== shotNodeId) continue;
    const src = nodes.find((n) => n.id === edge.source);
    if (src?.type === "image") {
      const anchor = readImageEdgeAnchor(edge.data);
      frames.push({
        nodeId: src.id,
        edgeId: edge.id,
        role: "firstFrame",
        frameRole: anchor.role,
        framePosition: anchor.position,
        label: src.data.label || src.data.filename || "关键帧",
        assetId: src.data.assetId,
        assetUrl: src.data.assetUrl,
        filename: src.data.filename,
      });
      continue;
    }
    if (src?.type !== "character") continue;
    const character = charactersById.get(src.data.characterId);
    const images = resolveNodeImages(character, src.data, characterRefsContext);
    if (images.length === 0) {
      refs.push({
        nodeId: src.id,
        role: "characterRef",
        label: character?.name ?? "角色",
      });
      continue;
    }
    for (const img of images) {
      refs.push({
        nodeId: src.id,
        role: "characterRef",
        label: `${character?.name ?? "角色"} · ${img.label}`,
        assetUrl: img.assetUrl,
      });
    }
  }

  frames.sort((a, b) => (a.framePosition ?? 0) - (b.framePosition ?? 0));
  return [...frames, ...refs];
}

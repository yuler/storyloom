import type { Character } from "@storyloom/shared";
import type { StoryFlowNode } from "@/types/canvas";
import { resolveNodeImages } from "./characterRefs";

export interface ShotLinkedImage {
  nodeId: string;
  role: "firstFrame" | "characterRef";
  label: string;
  assetUrl?: string;
}

/** Images wired into a shot: first-frame image nodes, then character refs. */
export function listShotLinkedImages(
  shotNodeId: string,
  nodes: ReadonlyArray<StoryFlowNode>,
  edges: ReadonlyArray<{ source: string; target: string }>,
  charactersById: ReadonlyMap<string, Character>
): ShotLinkedImage[] {
  const frames: ShotLinkedImage[] = [];
  const refs: ShotLinkedImage[] = [];

  for (const edge of edges) {
    if (edge.target !== shotNodeId) continue;
    const src = nodes.find((n) => n.id === edge.source);
    if (src?.type === "image") {
      frames.push({
        nodeId: src.id,
        role: "firstFrame",
        label: src.data.label || src.data.filename || "首帧图",
        assetUrl: src.data.assetUrl,
      });
      continue;
    }
    if (src?.type !== "character") continue;
    const character = charactersById.get(src.data.characterId);
    const images = resolveNodeImages(character, src.data);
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

  return [...frames, ...refs];
}

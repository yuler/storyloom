import {
  getCharacterDefaultRefImage,
  MAX_SHOT_REF_IMAGES,
  type Character,
  type CharacterImage,
} from "@storyloom/shared";
import type { StoryFlowNode } from "@/types/canvas";

interface CharacterNodeImageData {
  imageIds?: string[];
  /** legacy: single selected image */
  imageId?: string;
}

/**
 * Images a character node sends as ref_images to connected shots.
 * Explicit selection wins; otherwise follow the character's default ref image.
 */
export function resolveNodeImages(
  character: Character | undefined,
  data: CharacterNodeImageData
): CharacterImage[] {
  if (!character) return [];
  const ids = data.imageIds ?? (data.imageId ? [data.imageId] : []);
  const picked = ids
    .map((id) => character.images.find((img) => img.id === id))
    .filter((img): img is CharacterImage => Boolean(img))
    .slice(0, MAX_SHOT_REF_IMAGES);
  if (picked.length > 0) return picked;

  const fallback = getCharacterDefaultRefImage(character);
  return fallback ? [fallback] : [];
}

/** Total ref_images a shot receives from all connected character nodes. */
export function countShotRefImages(
  shotNodeId: string,
  nodes: ReadonlyArray<StoryFlowNode>,
  edges: ReadonlyArray<{ source: string; target: string }>,
  charactersById: ReadonlyMap<string, Character>
): number {
  let total = 0;
  for (const edge of edges) {
    if (edge.target !== shotNodeId) continue;
    const src = nodes.find((n) => n.id === edge.source);
    if (src?.type !== "character") continue;
    total += resolveNodeImages(
      charactersById.get(src.data.characterId),
      src.data
    ).length;
  }
  return total;
}

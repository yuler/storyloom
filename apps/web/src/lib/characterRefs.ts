import {
  getCharacterDefaultRefImage,
  MAX_SHOT_REF_IMAGES,
  resolveCharacterStyling,
  type Character,
  type CharacterImage,
  type EpisodeStoryboard,
  type ProjectCastMember,
} from "@storyloom/shared";
import type { StoryFlowNode } from "@/types/canvas";

interface CharacterNodeImageData {
  imageIds?: string[];
  /** legacy: single selected image */
  imageId?: string;
}

export interface ResolveNodeImagesContext {
  projectCast?: ReadonlyArray<ProjectCastMember> | null;
  episodeStoryboard?: Partial<
    Pick<EpisodeStoryboard, "characterStylingMap" | "characterImageMap">
  > | null;
}

function resolveDefaultNodeImage(
  character: Character,
  context?: ResolveNodeImagesContext
): CharacterImage | null {
  if (context) {
    const projectCast = context.projectCast?.find(
      (m) => m.characterId === character.id
    );
    const episodeStyling =
      context.episodeStoryboard?.characterStylingMap?.[character.id];
    const legacyImageId =
      context.episodeStoryboard?.characterImageMap?.[character.id];
    const resolved = resolveCharacterStyling(character, {
      projectCast,
      episodeStyling,
      legacyImageId,
    });
    if (resolved.ref2vaImage) return resolved.ref2vaImage;
  }
  return getCharacterDefaultRefImage(character);
}

/**
 * Describe which inheritance level provides the default ref image for a character node.
 */
export function describeNodeDefaultSource(
  character: Character,
  context?: ResolveNodeImagesContext
): string {
  const portraits = character.images.filter((img) => img.kind === "portrait");
  const findPortrait = (id?: string | null) =>
    id ? (portraits.find((img) => img.id === id) ?? null) : null;

  const epStyling =
    context?.episodeStoryboard?.characterStylingMap?.[character.id];
  const epImg =
    findPortrait(epStyling?.portraitImageId) ??
    findPortrait(epStyling?.outfitImageId);
  if (epImg) {
    return `本集定妆（${epImg.label}）`;
  }

  const cast = context?.projectCast?.find(
    (m) => m.characterId === character.id
  );
  const projImg =
    findPortrait(cast?.portraitImageId) ?? findPortrait(cast?.outfitImageId);
  if (projImg) {
    return `项目默认（${projImg.label}）`;
  }

  const defImg = getCharacterDefaultRefImage(character);
  if (defImg) {
    return `角色默认（${defImg.label}）`;
  }
  return "角色默认参考图";
}

/**
 * Images a character node sends as ref_images to connected shots.
 * Explicit selection wins; otherwise follow Episode styling -> Project cast -> Character default.
 */
export function resolveNodeImages(
  character: Character | undefined,
  data: CharacterNodeImageData,
  context?: ResolveNodeImagesContext
): CharacterImage[] {
  if (!character) return [];
  const ids = data.imageIds ?? (data.imageId ? [data.imageId] : []);
  const picked = ids
    .map((id) => character.images.find((img) => img.id === id))
    .filter((img): img is CharacterImage => Boolean(img))
    .slice(0, MAX_SHOT_REF_IMAGES);
  if (picked.length > 0) return picked;

  const fallback = resolveDefaultNodeImage(character, context);
  return fallback ? [fallback] : [];
}

/** Total ref_images a shot receives from all connected character nodes. */
export function countShotRefImages(
  shotNodeId: string,
  nodes: ReadonlyArray<StoryFlowNode>,
  edges: ReadonlyArray<{ source: string; target: string }>,
  charactersById: ReadonlyMap<string, Character>,
  context?: ResolveNodeImagesContext
): number {
  let total = 0;
  for (const edge of edges) {
    if (edge.target !== shotNodeId) continue;
    const src = nodes.find((n) => n.id === edge.source);
    if (src?.type !== "character") continue;
    total += resolveNodeImages(
      charactersById.get(src.data.characterId),
      src.data,
      context
    ).length;
  }
  return total;
}

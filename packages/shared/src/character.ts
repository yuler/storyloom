import type { Character, CharacterImage, CharacterOutfit } from "./schemas";

export type CharacterLike = {
  summary?: string;
  description?: string;
  outfits?: CharacterOutfit[];
  images?: CharacterImage[];
};

/**
 * Default reference image for generation (Canvas ref2va & Storyboard):
 * default portrait/outfit -> first portrait -> first outfit -> any default -> first image.
 */
export function getCharacterDefaultRefImage(
  character: Pick<CharacterLike, "images"> | undefined
): CharacterImage | null {
  const images = character?.images ?? [];
  if (images.length === 0) return null;
  return (
    images.find(
      (img) =>
        img.isDefault && (img.kind === "portrait" || img.kind === "outfit")
    ) ??
    images.find((img) => img.kind === "portrait") ??
    images.find((img) => img.kind === "outfit") ??
    images.find((img) => img.isDefault) ??
    images[0] ??
    null
  );
}

/**
 * Display avatar image for UI cards and sidebar lists:
 * dedicated Q-version avatar -> fallback to default ref image -> first image.
 */
export function getCharacterAvatarImage(
  character: Pick<CharacterLike, "images"> | undefined
): CharacterImage | null {
  const images = character?.images ?? [];
  if (images.length === 0) return null;
  return (
    images.find((img) => img.kind === "avatar") ??
    getCharacterDefaultRefImage(character)
  );
}

/**
 * Default outfit for a character.
 */
export function getCharacterDefaultOutfit(
  character: Pick<CharacterLike, "outfits"> | undefined
): CharacterOutfit | null {
  const outfits = character?.outfits ?? [];
  if (outfits.length === 0) return null;
  return outfits.find((o) => o.isDefault) ?? outfits[0] ?? null;
}

/**
 * Resolve the outfit text relevant to a character (matching a specific image's outfit if selected,
 * otherwise falling back to the character's default outfit).
 */
export function resolveCharacterOutfitText(
  character: CharacterLike | undefined,
  selectedImage?: Pick<CharacterImage, "outfitId"> | null
): string {
  if (!character) return "";
  const outfits = character.outfits ?? [];
  const matched =
    (selectedImage?.outfitId
      ? outfits.find((o) => o.id === selectedImage.outfitId)
      : null) ?? getCharacterDefaultOutfit(character);
  if (!matched) return "";
  const desc = matched.description.trim();
  const name = matched.name.trim();
  if (desc && name && name !== "默认服装") return `${name}（${desc}）`;
  return desc || name;
}

/**
 * Short display subtitle for cards/lists: summary -> description -> default outfit.
 */
export function getCharacterSubtitle(
  character: CharacterLike | undefined
): string {
  if (!character) return "";
  return (
    character.summary?.trim() ||
    character.description?.trim() ||
    resolveCharacterOutfitText(character)
  );
}

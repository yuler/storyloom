import type {
  CharacterImage,
  CharacterOutfit,
  CharacterStyling,
  ProjectCastMember,
} from "./schemas";

export type CharacterLike = {
  summary?: string;
  description?: string;
  outfits?: CharacterOutfit[];
  images?: CharacterImage[];
};

/**
 * Default portrait image for a character (kind === "portrait"):
 * default portrait -> first portrait -> null.
 */
export function getCharacterDefaultPortraitImage(
  character: Pick<CharacterLike, "images"> | undefined
): CharacterImage | null {
  const portraits = (character?.images ?? []).filter(
    (img) => img.kind === "portrait"
  );
  if (portraits.length === 0) return null;
  return portraits.find((img) => img.isDefault) ?? portraits[0] ?? null;
}

/**
 * Default outfit image for a character (kind === "outfit"):
 * default outfit image -> first outfit image -> null.
 */
export function getCharacterDefaultOutfitImage(
  character: Pick<CharacterLike, "images"> | undefined
): CharacterImage | null {
  const outfits = (character?.images ?? []).filter(
    (img) => img.kind === "outfit"
  );
  if (outfits.length === 0) return null;
  return outfits.find((img) => img.isDefault) ?? outfits[0] ?? null;
}

/**
 * Default reference image for generation (Canvas ref2va & Storyboard):
 * default outfit/portrait -> first outfit -> first portrait -> any default -> first image.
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
 * otherwise falling back to the image label or the character's default outfit).
 */
export function resolveCharacterOutfitText(
  character: CharacterLike | undefined,
  selectedImage?: Pick<CharacterImage, "outfitId" | "kind" | "label"> | null
): string {
  if (!character) return "";
  const outfits = character.outfits ?? [];
  if (selectedImage?.outfitId) {
    const matched = outfits.find((o) => o.id === selectedImage.outfitId);
    if (matched) {
      const desc = matched.description.trim();
      const name = matched.name.trim();
      if (desc && name && name !== "默认服装") return `${name}（${desc}）`;
      return desc || name;
    }
  }
  if (selectedImage?.kind === "outfit") {
    const label = selectedImage.label?.trim();
    if (label && label !== "默认形象" && label !== "服装照片") {
      return label;
    }
  }
  const fallback = getCharacterDefaultOutfit(character);
  if (!fallback) return "";
  const desc = fallback.description.trim();
  const name = fallback.name.trim();
  if (desc && name && name !== "默认服装") return `${name}（${desc}）`;
  return desc || name;
}

export interface ResolveCharacterStylingOptions {
  projectCast?: Pick<
    ProjectCastMember,
    "portraitImageId" | "outfitImageId"
  > | null;
  episodeStyling?: CharacterStyling | null;
  /** Backwards-compatible single image override from legacy `characterImageMap`. */
  legacyImageId?: string | null;
  /** Optional shot-level outfit override (`kind === "outfit"` image id). */
  shotOutfitImageId?: string | null;
}

export interface ResolvedCharacterStyling {
  portraitImage: CharacterImage | null;
  outfitImage: CharacterImage | null;
  /** Primary image for H3 ref2va: prefers outfit image, falls back to portrait image. */
  ref2vaImage: CharacterImage | null;
  /** Human-readable outfit description for DeepSeek & Gemini prompts. */
  outfitText: string;
}

/**
 * Resolve effective portrait + outfit styling across the inheritance chain:
 * Character default -> Project cast -> Episode styling -> Shot outfit override.
 * Avatar and real photos are excluded from portrait/outfit slots.
 */
export function resolveCharacterStyling(
  character: CharacterLike | undefined,
  options?: ResolveCharacterStylingOptions
): ResolvedCharacterStyling {
  const images = character?.images ?? [];
  const portraits = images.filter((img) => img.kind === "portrait");
  const outfits = images.filter((img) => img.kind === "outfit");

  const findById = (
    list: readonly CharacterImage[],
    id?: string | null
  ): CharacterImage | null => {
    if (!id) return null;
    return list.find((img) => img.id === id) ?? null;
  };

  const legacyImage = options?.legacyImageId
    ? (images.find((img) => img.id === options.legacyImageId) ?? null)
    : null;

  const portraitImage =
    findById(portraits, options?.episodeStyling?.portraitImageId) ??
    findById(portraits, options?.projectCast?.portraitImageId) ??
    (legacyImage?.kind === "portrait" ? legacyImage : null) ??
    getCharacterDefaultPortraitImage(character);

  const outfitImage =
    findById(outfits, options?.shotOutfitImageId) ??
    findById(outfits, options?.episodeStyling?.outfitImageId) ??
    findById(outfits, options?.projectCast?.outfitImageId) ??
    (legacyImage?.kind === "outfit" ? legacyImage : null) ??
    getCharacterDefaultOutfitImage(character);

  const ref2vaImage =
    outfitImage ??
    portraitImage ??
    (legacyImage &&
    legacyImage.kind !== "avatar" &&
    legacyImage.kind !== "real"
      ? legacyImage
      : null);

  const outfitText = resolveCharacterOutfitText(character, outfitImage);

  return {
    portraitImage,
    outfitImage,
    ref2vaImage,
    outfitText,
  };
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

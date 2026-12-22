import type {
  CharacterImage,
  CharacterStyling,
  ProjectCastMember,
} from "./schemas";

export type CharacterLike = {
  summary?: string;
  description?: string;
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
 * Default reference image for generation (Canvas ref2va & Storyboard):
 * default portrait -> first portrait -> any default -> first image.
 */
export function getCharacterDefaultRefImage(
  character: Pick<CharacterLike, "images"> | undefined
): CharacterImage | null {
  const images = character?.images ?? [];
  if (images.length === 0) return null;
  return (
    images.find((img) => img.isDefault && img.kind === "portrait") ??
    images.find((img) => img.kind === "portrait") ??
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

export interface ResolveCharacterStylingOptions {
  projectCast?: Pick<
    ProjectCastMember,
    "portraitImageId" | "outfitImageId"
  > | null;
  episodeStyling?: CharacterStyling | null;
  /** Backwards-compatible single image override from legacy `characterImageMap`. */
  legacyImageId?: string | null;
  /** Optional shot-level portrait override (`kind === "portrait"` image id). */
  shotPortraitImageId?: string | null;
}

export interface ResolvedCharacterStyling {
  portraitImage: CharacterImage | null;
  /** Primary image for H3 ref2va: the resolved portrait image. */
  ref2vaImage: CharacterImage | null;
}

/**
 * Resolve effective portrait image across the inheritance chain:
 * Shot override -> Episode styling -> Project cast -> Legacy image -> Character default.
 * Avatar and real photos are excluded from portrait slots.
 */
export function resolveCharacterStyling(
  character: CharacterLike | undefined,
  options?: ResolveCharacterStylingOptions
): ResolvedCharacterStyling {
  const images = character?.images ?? [];
  const portraits = images.filter((img) => img.kind === "portrait");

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
    findById(portraits, options?.shotPortraitImageId) ??
    findById(portraits, options?.episodeStyling?.portraitImageId) ??
    findById(portraits, options?.episodeStyling?.outfitImageId) ??
    findById(portraits, options?.projectCast?.portraitImageId) ??
    findById(portraits, options?.projectCast?.outfitImageId) ??
    (legacyImage?.kind === "portrait" ? legacyImage : null) ??
    getCharacterDefaultPortraitImage(character);

  const ref2vaImage =
    portraitImage ??
    (legacyImage &&
    legacyImage.kind !== "avatar" &&
    legacyImage.kind !== "real"
      ? legacyImage
      : null);

  return {
    portraitImage,
    ref2vaImage,
  };
}

/**
 * Short display subtitle for cards/lists: summary -> description.
 */
export function getCharacterSubtitle(
  character: CharacterLike | undefined
): string {
  if (!character) return "";
  return character.summary?.trim() || character.description?.trim() || "";
}

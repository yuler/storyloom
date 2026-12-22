import {
  getCharacterDefaultRefImage,
  resolveCharacterOutfitText,
  resolveCharacterStyling,
} from "./character";
import type {
  Character,
  CharacterImage,
  CharacterOutfit,
  CharacterStyling,
  EpisodeStoryboard,
  ProjectCastMember,
  StoryboardShotPlan,
} from "./schemas";

export type StoryboardCharacterLike = Pick<Character, "id" | "name"> & {
  summary?: string;
  description?: string;
  outfits?: CharacterOutfit[];
  images?: CharacterImage[];
};

export interface StoryboardCharacterImageSlot {
  role: "portrait" | "outfit";
  characterId: string;
  characterName: string;
  image: CharacterImage;
  /** 1-based index matching the copied reference sheet tile / file order. */
  imageIndex: number;
  /** Short human-readable tag, e.g. "定妆照" or "服装：日常休闲". */
  roleLabel: string;
  /** True when this slot was added because a shot overrode the episode outfit. */
  isShotOverride?: boolean;
}

export interface StoryboardCharacterRef {
  character: StoryboardCharacterLike;
  portraitImage: CharacterImage | null;
  portraitImageIndex: number | null;
  outfitImage: CharacterImage | null;
  outfitImageIndex: number | null;
  outfitText: string;
  /** Ordered image slots (portrait first, then outfit) for Gemini sheet/file copy. */
  slots: StoryboardCharacterImageSlot[];
  /** Primary image (first slot if any) for backwards compatibility. */
  image: CharacterImage | null;
  /** 1-based index of primary image, or null if no image. */
  imageIndex: number | null;
}

export interface ResolveStoryboardRefsOptions {
  projectCast?: readonly ProjectCastMember[];
  characterStylingMap?: Readonly<Record<string, CharacterStyling>>;
  shotOutfitOverrides?: Readonly<Record<string, string>>;
}

export interface EpisodeGeminiRefs {
  refs: StoryboardCharacterRef[];
  /** All unique image slots across episode refs + shot-level outfit overrides, in 1-based order. */
  allSlots: StoryboardCharacterImageSlot[];
  /** Map `${characterId}::${outfitImageId}` -> slot for shot-level outfit overrides. */
  overrideSlotByKey: ReadonlyMap<string, StoryboardCharacterImageSlot>;
}

/**
 * Convert a shot duration in seconds to frame count using episode/project fps.
 */
export function durationSecToFrames(durationSec: number, fps = 24): number {
  const safeSec = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 5;
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 24;
  return Math.max(16, Math.round(safeSec * safeFps));
}

/**
 * Sort files naturally by filename (e.g. shot1.png, shot2.png, shot10.png).
 */
export function sortNamedItemsNaturally<T extends { name: string }>(
  items: readonly T[]
): T[] {
  return [...items].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, {
      numeric: true,
      sensitivity: "base",
    })
  );
}

/**
 * Pick the reference image for a character in storyboard mode:
 * explicit selection -> default portrait/outfit -> first portrait -> first outfit -> first image.
 */
export function pickStoryboardCharacterImage(
  character: Pick<Character, "images"> | { images?: CharacterImage[] },
  selectedImageId?: string | null
): CharacterImage | null {
  const images = character.images ?? [];
  if (images.length === 0) return null;
  if (selectedImageId) {
    const explicit = images.find((img) => img.id === selectedImageId);
    if (explicit) return explicit;
  }
  return getCharacterDefaultRefImage(character);
}

/**
 * Collect unique character IDs referenced by the episode storyboard or any of its shots.
 */
export function collectStoryboardCharacterIds(
  storyboard: Pick<EpisodeStoryboard, "characterIds" | "shots">
): string[] {
  return Array.from(
    new Set([
      ...storyboard.characterIds,
      ...storyboard.shots.flatMap((s) => s.characterIds),
    ])
  );
}

function isUsableImage(image: CharacterImage | null): image is CharacterImage {
  return Boolean(image && (image.assetUrl || image.assetId));
}

function outfitSlotLabel(
  character: StoryboardCharacterLike,
  outfitImage: CharacterImage
): string {
  const matchedOutfit = outfitImage.outfitId
    ? (character.outfits ?? []).find((o) => o.id === outfitImage.outfitId)
    : null;
  const name = matchedOutfit?.name?.trim() || outfitImage.label?.trim();
  if (name && name !== "默认形象" && name !== "服装照片" && name !== "outfit") {
    return `服装：${name}`;
  }
  return "服装照";
}

function portraitSlotLabel(portraitImage: CharacterImage): string {
  const label = portraitImage.label?.trim();
  if (
    label &&
    label !== "默认形象" &&
    label !== "人物定妆照" &&
    label !== "portrait"
  ) {
    return `定妆照（${label}）`;
  }
  return "定妆照";
}

/**
 * Resolve ordered character references with 1-based image numbering matching copied images.
 * For Gemini keyframes, each character contributes portrait + outfit (when available).
 */
export function resolveStoryboardCharacterRefs(
  characterIds: readonly string[],
  charactersById: ReadonlyMap<string, StoryboardCharacterLike>,
  characterImageMap?: Readonly<Record<string, string>>,
  options?: ResolveStoryboardRefsOptions
): StoryboardCharacterRef[] {
  const castByCharId = new Map(
    (options?.projectCast ?? []).map((m) => [m.characterId, m])
  );
  const refs: StoryboardCharacterRef[] = [];
  const seen = new Set<string>();
  let nextImageIndex = 1;

  for (const id of characterIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const character = charactersById.get(id);
    if (!character) continue;

    const resolved = resolveCharacterStyling(character, {
      projectCast: castByCharId.get(id),
      episodeStyling: options?.characterStylingMap?.[id],
      legacyImageId: characterImageMap?.[id],
      shotOutfitImageId: options?.shotOutfitOverrides?.[id],
    });

    const portraitImage = isUsableImage(resolved.portraitImage)
      ? resolved.portraitImage
      : null;
    const outfitImage = isUsableImage(resolved.outfitImage)
      ? resolved.outfitImage
      : null;

    const slots: StoryboardCharacterImageSlot[] = [];
    let portraitImageIndex: number | null = null;
    let outfitImageIndex: number | null = null;

    if (portraitImage) {
      portraitImageIndex = nextImageIndex++;
      slots.push({
        role: "portrait",
        characterId: character.id,
        characterName: character.name,
        image: portraitImage,
        imageIndex: portraitImageIndex,
        roleLabel: portraitSlotLabel(portraitImage),
      });
    }

    if (outfitImage && outfitImage.id !== portraitImage?.id) {
      outfitImageIndex = nextImageIndex++;
      slots.push({
        role: "outfit",
        characterId: character.id,
        characterName: character.name,
        image: outfitImage,
        imageIndex: outfitImageIndex,
        roleLabel: outfitSlotLabel(character, outfitImage),
      });
    }

    refs.push({
      character,
      portraitImage,
      portraitImageIndex,
      outfitImage,
      outfitImageIndex,
      outfitText: resolved.outfitText,
      slots,
      image: slots[0]?.image ?? null,
      imageIndex: slots[0]?.imageIndex ?? null,
    });
  }

  return refs;
}

/**
 * Resolve all Gemini reference slots for an entire episode storyboard,
 * including base portrait + outfit slots and any extra shot-level outfit overrides.
 */
export function resolveEpisodeGeminiRefs(
  storyboard: Pick<
    EpisodeStoryboard,
    "characterIds" | "characterImageMap" | "characterStylingMap" | "shots"
  >,
  charactersById: ReadonlyMap<string, StoryboardCharacterLike>,
  projectCast?: readonly ProjectCastMember[]
): EpisodeGeminiRefs {
  const allCharIds = collectStoryboardCharacterIds(storyboard);
  const refs = resolveStoryboardCharacterRefs(
    allCharIds,
    charactersById,
    storyboard.characterImageMap,
    {
      projectCast,
      characterStylingMap: storyboard.characterStylingMap,
    }
  );

  const allSlots: StoryboardCharacterImageSlot[] = refs.flatMap((r) => r.slots);
  const refByCharId = new Map(refs.map((r) => [r.character.id, r]));
  const overrideSlotByKey = new Map<string, StoryboardCharacterImageSlot>();
  let nextImageIndex = allSlots.length + 1;

  for (const shot of storyboard.shots) {
    if ((shot.mode ?? "i2v") === "ref2va") continue;
    const overrides = shot.characterOutfitOverrides ?? {};
    for (const charId of shot.characterIds) {
      const overrideImgId = overrides[charId];
      if (!overrideImgId) continue;
      const baseRef = refByCharId.get(charId);
      if (!baseRef) continue;
      if (baseRef.outfitImage?.id === overrideImgId) continue;

      const key = `${charId}::${overrideImgId}`;
      if (overrideSlotByKey.has(key)) continue;

      const img = (baseRef.character.images ?? []).find(
        (i) => i.id === overrideImgId && i.kind === "outfit"
      );
      if (!isUsableImage(img ?? null)) continue;

      const slot: StoryboardCharacterImageSlot = {
        role: "outfit",
        characterId: baseRef.character.id,
        characterName: baseRef.character.name,
        image: img!,
        imageIndex: nextImageIndex++,
        roleLabel: outfitSlotLabel(baseRef.character, img!),
        isShotOverride: true,
      };
      allSlots.push(slot);
      overrideSlotByKey.set(key, slot);
    }
  }

  return { refs, allSlots, overrideSlotByKey };
}

function formatCharacterDetail(ref: StoryboardCharacterRef): string {
  const {
    character,
    portraitImageIndex,
    outfitImageIndex,
    outfitImage,
    outfitText,
  } = ref;
  const details: string[] = [];
  if (portraitImageIndex === null && outfitImageIndex === null) {
    details.push("暂无参考图，请按文字设定绘制");
  }
  if (character.summary?.trim()) {
    details.push(`简介：${character.summary.trim()}`);
  }
  if (character.description?.trim()) {
    details.push(`设定：${character.description.trim()}`);
  }
  const resolvedOutfitText =
    outfitText || resolveCharacterOutfitText(character, outfitImage);
  if (resolvedOutfitText) {
    details.push(`穿搭：${resolvedOutfitText}`);
  }
  const suffix = details.length > 0 ? `（${details.join("；")}）` : "";

  if (portraitImageIndex !== null && outfitImageIndex !== null) {
    const outfitLabel = outfitImage
      ? outfitSlotLabel(character, outfitImage)
      : "服装照";
    return `- ${character.name}：图 ${portraitImageIndex}（定妆照，锚定脸部/发型/表情与画风）+ 图 ${outfitImageIndex}（${outfitLabel}，严格按此图穿搭）${suffix}`;
  }
  if (portraitImageIndex !== null) {
    return `- 图 ${portraitImageIndex}：${character.name}${suffix}`;
  }
  if (outfitImageIndex !== null) {
    return `- 图 ${outfitImageIndex}：${character.name}${suffix}`;
  }
  return `- ${character.name}${suffix}`;
}

function formatCharacterSection(
  refs: readonly StoryboardCharacterRef[],
  scopeLabel: string,
  extraOverrideSlots?: readonly StoryboardCharacterImageSlot[]
): string | null {
  if (refs.length === 0) return null;
  const hasAnyImage = refs.some((r) => r.slots.length > 0);
  const hasDualSlots = refs.some(
    (r) => r.portraitImageIndex !== null && r.outfitImageIndex !== null
  );
  const header = hasAnyImage
    ? hasDualSlots
      ? `${scopeLabel}（若附上的是一张角色参考合图，按图上标注的「图 N」编号对应；若附上的是多张独立原图，按附件顺序依次对应；请严格保持每个角色的五官、发型、体型与画风以「定妆照」为准，服装穿搭严格按指定的「服装照」为准；参考图仅用于角色外观与穿搭，切勿复现参考图中的多视图拼图、版式、文字标注或色卡）：`
      : `${scopeLabel}（若附上的是一张角色参考合图，按图上标注的「图 N」编号对应；若附上的是多张独立原图，按附件顺序依次对应；请严格保持每个角色的五官、发型、体型与服装一致；参考图仅用于角色外观与穿搭，切勿复现参考图中的多视图拼图、版式、文字标注或色卡）：`
    : `${scopeLabel}（暂无参考图，请按以下文字设定保持角色形象一致）：`;
  const lines = refs.map(formatCharacterDetail);
  if (extraOverrideSlots && extraOverrideSlots.length > 0) {
    for (const slot of extraOverrideSlots) {
      lines.push(
        `- 图 ${slot.imageIndex}：${slot.characterName} 单镜换装（${slot.roleLabel}，仅用于下文注明该图的分镜）`
      );
    }
  }
  return `${header}\n${lines.join("\n")}`;
}

function formatShotCharacterInline(
  shot: Pick<StoryboardShotPlan, "characterIds" | "characterOutfitOverrides">,
  refByCharId: ReadonlyMap<string, StoryboardCharacterRef>,
  overrideSlotByKey?: ReadonlyMap<string, StoryboardCharacterImageSlot>
): string[] {
  const labels: string[] = [];
  for (const id of shot.characterIds) {
    const ref = refByCharId.get(id);
    if (!ref) continue;

    const overrideId = shot.characterOutfitOverrides?.[id];
    const overrideSlot = overrideId
      ? overrideSlotByKey?.get(`${id}::${overrideId}`)
      : undefined;

    if (overrideSlot) {
      if (ref.portraitImageIndex !== null) {
        labels.push(
          `${ref.character.name}（定妆 图 ${ref.portraitImageIndex} + 换装 图 ${overrideSlot.imageIndex}：${overrideSlot.roleLabel}）`
        );
      } else {
        labels.push(
          `${ref.character.name}（换装 图 ${overrideSlot.imageIndex}：${overrideSlot.roleLabel}）`
        );
      }
      continue;
    }

    if (ref.portraitImageIndex !== null && ref.outfitImageIndex !== null) {
      labels.push(
        `${ref.character.name}（定妆 图 ${ref.portraitImageIndex} + 服装 图 ${ref.outfitImageIndex}）`
      );
    } else if (ref.imageIndex !== null) {
      labels.push(`${ref.character.name}（图 ${ref.imageIndex}）`);
    } else {
      labels.push(ref.character.name);
    }
  }
  return labels;
}

/**
 * Build a single-shot prompt text ready to paste into Gemini.
 */
export function buildGeminiShotCopy(
  shot: StoryboardShotPlan,
  charactersById: ReadonlyMap<string, StoryboardCharacterLike>,
  styleContext?: string,
  storyContext?: string,
  characterImageMap?: Readonly<Record<string, string>>,
  options?: Omit<ResolveStoryboardRefsOptions, "shotOutfitOverrides">
): string {
  const parts: string[] = [];
  const refs = resolveStoryboardCharacterRefs(
    shot.characterIds,
    charactersById,
    characterImageMap,
    {
      ...options,
      shotOutfitOverrides: shot.characterOutfitOverrides,
    }
  );

  parts.push(
    `请根据以下分镜说明${refs.some((r) => r.slots.length > 0) ? "与随本消息附上的角色设定图" : ""}，生成 1 张独立的 16:9 横屏高清分镜首帧图（镜 ${shot.order}：${shot.title}）。参考图仅用于角色外观与穿搭，不要拼图，不要复现参考图中的多视图版式，不要在画面中出现任何文字、标签、箭头、色卡、字幕、水印或分镜编号。`
  );
  if (storyContext?.trim()) {
    parts.push(`故事背景：\n${storyContext.trim()}`);
  }
  if (styleContext?.trim()) {
    parts.push(`整体画风要求：${styleContext.trim()}`);
  }
  const charSection = formatCharacterSection(refs, "本镜出场角色与参考图对照");
  if (charSection) {
    parts.push(charSection);
  }
  parts.push(
    `本镜画面描述（镜 ${shot.order}：${shot.title}）：\n${shot.imagePrompt.trim()}`
  );
  return parts.join("\n\n");
}

/**
 * Build a combined prompt containing full story context, character-to-image mapping,
 * and every i2v shot's keyframe description so Gemini generates one image per i2v shot in order.
 * Shots marked as `ref2va` are skipped because they use character reference images directly.
 */
export function buildGeminiStoryboardCopyAll(
  storyboard: EpisodeStoryboard,
  charactersById: ReadonlyMap<string, StoryboardCharacterLike>,
  styleContext?: string,
  projectCast?: readonly ProjectCastMember[]
): string {
  const i2vShots = storyboard.shots.filter(
    (shot) => (shot.mode ?? "i2v") !== "ref2va"
  );
  if (i2vShots.length === 0) return "";

  const parts: string[] = [];
  const count = i2vShots.length;
  const skippedRef2va = storyboard.shots.length - count;
  const { refs, allSlots, overrideSlotByKey } = resolveEpisodeGeminiRefs(
    storyboard,
    charactersById,
    projectCast
  );
  const refByCharId = new Map(refs.map((r) => [r.character.id, r]));
  const hasAnyImage = allSlots.length > 0;
  const extraOverrideSlots = allSlots.filter((s) => s.isShotOverride);

  parts.push(
    [
      `请根据以下完整分镜脚本${hasAnyImage ? "与随本消息附上的角色设定图" : ""}，按镜号顺序逐张生成 ${count} 张独立的 16:9 横屏高清分镜首帧图${skippedRef2va > 0 ? `（已自动跳过 ${skippedRef2va} 个 ref2va 角色参考镜头）` : ""}。`,
      `生成要求：`,
      `1. 每个分镜单独输出 1 张图（共 ${count} 张），绝对不要合并成多宫格拼图；`,
      `2. 每张图前请注明对应的镜号与标题（例如「镜 1：xxx」），方便逐镜核对保存；`,
      `3. 参考图仅用于角色外观与穿搭，切勿把参考图中的多视图版式、文字标注或色卡带入画面；画面中不要出现任何文字、标签、箭头、色卡、字幕、水印、对话框或分镜编号；`,
      `4. 全片保持统一的画风、光影色调、场景连贯性与角色外貌/服装一致。`,
    ].join("\n")
  );

  if (storyboard.story.trim()) {
    parts.push(`故事背景 / 剧情概要：\n${storyboard.story.trim()}`);
  }

  if (styleContext?.trim()) {
    parts.push(`整体画风要求：${styleContext.trim()}`);
  }

  const charSection = formatCharacterSection(
    refs,
    "出场角色与参考图对照",
    extraOverrideSlots
  );
  if (charSection) {
    parts.push(charSection);
  }

  const shotBlocks = i2vShots.map((shot) => {
    const charLabels = formatShotCharacterInline(
      shot,
      refByCharId,
      overrideSlotByKey
    );
    const header = [
      `【镜 ${shot.order}：${shot.title}】`,
      `建议时长 ${shot.durationSec}s`,
      charLabels.length > 0 ? `出场：${charLabels.join("、")}` : null,
    ]
      .filter(Boolean)
      .join(" · ");
    return `${header}\n${shot.imagePrompt.trim()}`;
  });

  parts.push(
    `分镜画面列表（共 ${count} 镜需要首帧图，请按顺序逐镜出图）：\n\n${shotBlocks.join("\n\n")}`
  );
  return parts.join("\n\n");
}

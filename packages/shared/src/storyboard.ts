import {
  getCharacterDefaultRefImage,
  resolveCharacterOutfitText,
} from "./character";
import type {
  Character,
  CharacterImage,
  CharacterOutfit,
  EpisodeStoryboard,
  StoryboardShotPlan,
} from "./schemas";

export type StoryboardCharacterLike = Pick<Character, "id" | "name"> & {
  summary?: string;
  description?: string;
  outfits?: CharacterOutfit[];
  images?: CharacterImage[];
};

export interface StoryboardCharacterRef {
  character: StoryboardCharacterLike;
  image: CharacterImage | null;
  /** 1-based index matching the copied reference sheet tile / file order, or null if no image. */
  imageIndex: number | null;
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

/**
 * Resolve ordered character references with 1-based image numbering matching copied images.
 */
export function resolveStoryboardCharacterRefs(
  characterIds: readonly string[],
  charactersById: ReadonlyMap<string, StoryboardCharacterLike>,
  characterImageMap?: Readonly<Record<string, string>>
): StoryboardCharacterRef[] {
  const refs: StoryboardCharacterRef[] = [];
  const seen = new Set<string>();
  let nextImageIndex = 1;

  for (const id of characterIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const character = charactersById.get(id);
    if (!character) continue;
    const image = pickStoryboardCharacterImage(
      character,
      characterImageMap?.[id]
    );
    const hasUsableImage = Boolean(image && (image.assetUrl || image.assetId));
    refs.push({
      character,
      image: hasUsableImage ? image : null,
      imageIndex: hasUsableImage ? nextImageIndex++ : null,
    });
  }

  return refs;
}

function formatCharacterDetail(ref: StoryboardCharacterRef): string {
  const { character, image, imageIndex } = ref;
  const details: string[] = [];
  if (imageIndex === null) {
    details.push("暂无参考图，请按文字设定绘制");
  }
  if (character.summary?.trim()) {
    details.push(`简介：${character.summary.trim()}`);
  }
  if (character.description?.trim()) {
    details.push(`设定：${character.description.trim()}`);
  }
  const outfitText = resolveCharacterOutfitText(character, image);
  if (outfitText) {
    details.push(`穿搭：${outfitText}`);
  }
  const suffix = details.length > 0 ? `（${details.join("；")}）` : "";
  if (imageIndex !== null) {
    return `- 图 ${imageIndex}：${character.name}${suffix}`;
  }
  return `- ${character.name}${suffix}`;
}

function formatCharacterSection(
  refs: readonly StoryboardCharacterRef[],
  scopeLabel: string
): string | null {
  if (refs.length === 0) return null;
  const hasAnyImage = refs.some((r) => r.imageIndex !== null);
  const header = hasAnyImage
    ? `${scopeLabel}（若附上的是一张角色参考合图，按图上标注的「图 N」编号对应；若附上的是多张独立原图，按附件顺序依次对应；请严格保持每个角色的五官、发型、体型与服装一致）：`
    : `${scopeLabel}（暂无参考图，请按以下文字设定保持角色形象一致）：`;
  const lines = refs.map(formatCharacterDetail);
  return `${header}\n${lines.join("\n")}`;
}

function formatShotCharacterInline(
  characterIds: readonly string[],
  refByCharId: ReadonlyMap<string, StoryboardCharacterRef>
): string[] {
  const labels: string[] = [];
  for (const id of characterIds) {
    const ref = refByCharId.get(id);
    if (!ref) continue;
    labels.push(
      ref.imageIndex !== null
        ? `${ref.character.name}（图 ${ref.imageIndex}）`
        : ref.character.name
    );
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
  characterImageMap?: Readonly<Record<string, string>>
): string {
  const parts: string[] = [];
  const refs = resolveStoryboardCharacterRefs(
    shot.characterIds,
    charactersById,
    characterImageMap
  );

  parts.push(
    `请根据以下分镜说明${refs.some((r) => r.imageIndex !== null) ? "与随本消息附上的角色设定图" : ""}，生成 1 张独立的 16:9 横屏高清分镜首帧图（镜 ${shot.order}：${shot.title}）。不要拼图，不要在画面中出现任何文字、字幕、水印或分镜编号。`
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
  parts.push(`本镜画面描述（镜 ${shot.order}：${shot.title}）：\n${shot.imagePrompt.trim()}`);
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
  styleContext?: string
): string {
  const i2vShots = storyboard.shots.filter(
    (shot) => (shot.mode ?? "i2v") !== "ref2va"
  );
  if (i2vShots.length === 0) return "";

  const parts: string[] = [];
  const count = i2vShots.length;
  const skippedRef2va = storyboard.shots.length - count;
  const allCharIds = collectStoryboardCharacterIds(storyboard);
  const refs = resolveStoryboardCharacterRefs(
    allCharIds,
    charactersById,
    storyboard.characterImageMap
  );
  const refByCharId = new Map(refs.map((r) => [r.character.id, r]));
  const hasAnyImage = refs.some((r) => r.imageIndex !== null);

  parts.push(
    [
      `请根据以下完整分镜脚本${hasAnyImage ? "与随本消息附上的角色设定图" : ""}，按镜号顺序逐张生成 ${count} 张独立的 16:9 横屏高清分镜首帧图${skippedRef2va > 0 ? `（已自动跳过 ${skippedRef2va} 个 ref2va 角色参考镜头）` : ""}。`,
      `生成要求：`,
      `1. 每个分镜单独输出 1 张图（共 ${count} 张），绝对不要合并成多宫格拼图；`,
      `2. 每张图前请注明对应的镜号与标题（例如「镜 1：xxx」），方便逐镜核对保存；`,
      `3. 画面中不要出现任何文字、字幕、水印、对话框或分镜编号；`,
      `4. 全片保持统一的画风、光影色调、场景连贯性与角色外貌/服装一致。`,
    ].join("\n")
  );

  if (storyboard.story.trim()) {
    parts.push(`故事背景 / 剧情概要：\n${storyboard.story.trim()}`);
  }

  if (styleContext?.trim()) {
    parts.push(`整体画风要求：${styleContext.trim()}`);
  }

  const charSection = formatCharacterSection(refs, "出场角色与参考图对照");
  if (charSection) {
    parts.push(charSection);
  }

  const shotBlocks = i2vShots.map((shot) => {
    const charLabels = formatShotCharacterInline(shot.characterIds, refByCharId);
    const header = [
      `【镜 ${shot.order}：${shot.title}】`,
      `建议时长 ${shot.durationSec}s`,
      charLabels.length > 0 ? `出场：${charLabels.join("、")}` : null,
    ]
      .filter(Boolean)
      .join(" · ");
    return `${header}\n${shot.imagePrompt.trim()}`;
  });

  parts.push(`分镜画面列表（共 ${count} 镜需要首帧图，请按顺序逐镜出图）：\n\n${shotBlocks.join("\n\n")}`);
  return parts.join("\n\n");
}

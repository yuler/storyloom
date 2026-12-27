import { describeAspectRatio } from "./aspectRatio";
import {
  getCharacterDefaultRefImage,
  resolveCharacterStyling,
} from "./character";
import { resolveShotKeyframes } from "./keyframes";
import {
  formatProjectAssetKindLabel,
  pickProjectAssetImage,
  type ProjectAssetLike,
} from "./projectAsset";
import {
  formatFrameAnchorLabel,
  type Character,
  type CharacterImage,
  type CharacterStyling,
  type EpisodeStoryboard,
  type FrameAnchorRole,
  type ProjectAssetImage,
  type ProjectAssetKind,
  type ProjectCastMember,
  type StoryboardShotPlan,
} from "./schemas";

export type StoryboardCharacterLike = Pick<Character, "id" | "name"> & {
  summary?: string;
  description?: string;
  images?: CharacterImage[];
};

export interface StoryboardCharacterImageSlot {
  role: "portrait";
  characterId: string;
  characterName: string;
  image: CharacterImage;
  /** 1-based index matching the copied reference sheet tile / file order. */
  imageIndex: number;
  /** Short human-readable tag, e.g. "定妆照" or "定妆照（日常休闲）". */
  roleLabel: string;
  /** True when this slot was added because a shot overrode the episode portrait. */
  isShotOverride?: boolean;
}

export interface StoryboardCharacterRef {
  character: StoryboardCharacterLike;
  portraitImage: CharacterImage | null;
  portraitImageIndex: number | null;
  /** Ordered image slots (portrait) for Gemini sheet/file copy. */
  slots: StoryboardCharacterImageSlot[];
  /** Primary image (first slot if any) for backwards compatibility. */
  image: CharacterImage | null;
  /** 1-based index of primary image, or null if no image. */
  imageIndex: number | null;
}

export interface StoryboardProjectAssetSlot {
  role: "project_asset";
  projectAssetId: string;
  projectAssetName: string;
  projectAssetKind: ProjectAssetKind;
  image: ProjectAssetImage;
  /** 1-based index matching the copied reference sheet tile / file order. */
  imageIndex: number;
  /** Short human-readable tag, e.g. "场景" / "道具" / "元素". */
  roleLabel: string;
}

export type StoryboardGeminiImageSlot =
  | StoryboardCharacterImageSlot
  | StoryboardProjectAssetSlot;

export interface StoryboardProjectAssetRef {
  projectAsset: ProjectAssetLike;
  image: ProjectAssetImage | null;
  imageIndex: number | null;
  slot: StoryboardProjectAssetSlot | null;
}

export interface ResolveStoryboardRefsOptions {
  projectCast?: readonly ProjectCastMember[];
  characterStylingMap?: Readonly<Record<string, CharacterStyling>>;
  shotPortraitOverrides?: Readonly<Record<string, string>>;
}

export interface EpisodeGeminiRefs {
  refs: StoryboardCharacterRef[];
  projectAssetRefs: StoryboardProjectAssetRef[];
  /** All unique character portrait slots across episode refs + shot-level portrait overrides. */
  allSlots: StoryboardCharacterImageSlot[];
  /** All project asset slots numbered sequentially after character portrait slots. */
  allProjectAssetSlots: StoryboardProjectAssetSlot[];
  /** Combined 1-based ordered image slots: characters first, then project assets. */
  allImageSlots: StoryboardGeminiImageSlot[];
  /** Map `${characterId}::${portraitImageId}` -> slot for shot-level portrait overrides. */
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
 * Align frame count to MiniMax H3's discrete `17 * k + 5` grid
 * (e.g. 73, 90, 107, 124, 141, 158, 175, 192, 209, 226, 243).
 * Matches `align_frames` in `packages/colab/remote/remote_worker.py`.
 */
export function alignH3Frames(length: number): number {
  const safe = Number.isFinite(length) && length > 0 ? length : 124;
  const k = Math.max(1, Math.round((safe - 5) / 17));
  return 17 * k + 5;
}

/**
 * Align frame count UP to MiniMax H3's `17 * k + 5` grid so requested
 * durations never silently shrink (e.g. 4.0s / 96f -> 107f instead of 90f / 3.75s).
 */
export function alignH3FramesUp(length: number): number {
  const safe = Number.isFinite(length) && length > 0 ? length : 124;
  const k = Math.max(1, Math.ceil((safe - 5) / 17));
  return 17 * k + 5;
}

/**
 * Convert a shot duration in seconds directly to an upward-aligned H3 frame count.
 */
export function durationSecToH3Frames(durationSec: number, fps = 24): number {
  return alignH3FramesUp(durationSecToFrames(durationSec, fps));
}

/**
 * Count spoken characters (CJK + alphanumeric syllables) in a subtitle or dialogue text,
 * ignoring `[0.2-3.6]` relative timestamps and punctuation.
 */
export function countSpokenChars(text: string): number {
  if (!text) return 0;
  const stripped = text
    .replace(/\[[\d.\-–~]+\]\s*/g, "")
    .replace(/\[Chinese\]\s*/gi, "")
    .replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, "");
  return stripped.length;
}

/**
 * Compute minimum safe shot duration (seconds) for spoken dialogue:
 * - Silent shots return 0 (3~5s allowed).
 * - Spoken shots require at least 5s, floored by `ceil(chars / 3.5 + 1.2)` (capped at 10s).
 */
export function computeMinDialogueDurationSec(
  subtitle: string,
  videoPrompt?: string
): number {
  let spoken = subtitle?.trim() ?? "";
  if (!spoken && videoPrompt) {
    const matches = Array.from(videoPrompt.matchAll(/<d>([\s\S]*?)<\/d>/gi));
    spoken = matches.map((m) => m[1]).join(" ");
  }
  const chars = countSpokenChars(spoken);
  if (chars === 0) return 0;
  return Math.min(10, Math.max(5, Math.ceil(chars / 3.5 + 1.2)));
}

/**
 * Convert frame count back to duration in seconds (rounded to 0.1s).
 */
export function framesToDurationSec(
  frames: number | null | undefined,
  fps = 24
): number {
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 24;
  if (!frames || !Number.isFinite(frames) || frames <= 0) return 4;
  return Math.max(0.5, Math.round((frames / safeFps) * 10) / 10);
}

/**
 * Strip leading "镜 1：" / "镜 1:" numbering prefix from a shot name for clean title editing.
 */
export function stripShotOrderPrefix(name: string): string {
  const stripped = name.replace(/^镜\s*\d+\s*[:：]\s*/, "").trim();
  return stripped || name.trim();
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
 * explicit selection -> default portrait -> first portrait -> first image.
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
 * Collect unique project asset IDs referenced by the episode storyboard or any of its shots.
 */
export function collectStoryboardProjectAssetIds(
  storyboard: Pick<EpisodeStoryboard, "projectAssetIds" | "shots">
): string[] {
  return Array.from(
    new Set([
      ...(storyboard.projectAssetIds ?? []),
      ...storyboard.shots.flatMap((s) => s.projectAssetIds ?? []),
    ])
  );
}

/** Read shot-level portrait overrides, falling back to legacy `characterOutfitOverrides`. */
export function getShotPortraitOverrides(
  shot: Pick<
    StoryboardShotPlan,
    "characterPortraitOverrides" | "characterOutfitOverrides"
  >
): Readonly<Record<string, string>> {
  return {
    ...(shot.characterOutfitOverrides ?? {}),
    ...(shot.characterPortraitOverrides ?? {}),
  };
}

function isUsableImage(image: CharacterImage | null): image is CharacterImage {
  return Boolean(image && (image.assetUrl || image.assetId));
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
 * Each character contributes 1 portrait reference image (when available).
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
      shotPortraitImageId: options?.shotPortraitOverrides?.[id],
    });

    const portraitImage = isUsableImage(resolved.portraitImage)
      ? resolved.portraitImage
      : null;

    const slots: StoryboardCharacterImageSlot[] = [];
    let portraitImageIndex: number | null = null;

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

    refs.push({
      character,
      portraitImage,
      portraitImageIndex,
      slots,
      image: portraitImage,
      imageIndex: portraitImageIndex,
    });
  }

  return refs;
}

function isUsableProjectAssetImage(
  image: ProjectAssetImage | null
): image is ProjectAssetImage {
  return Boolean(image && (image.assetUrl || image.assetId));
}

/**
 * Resolve ordered project asset references starting at `startImageIndex`.
 */
export function resolveStoryboardProjectAssetRefs(
  assetIds: readonly string[],
  projectAssetsById: ReadonlyMap<string, ProjectAssetLike> | undefined,
  projectAssetImageMap?: Readonly<Record<string, string>>,
  startImageIndex = 1
): StoryboardProjectAssetRef[] {
  if (!projectAssetsById || projectAssetsById.size === 0) return [];
  const refs: StoryboardProjectAssetRef[] = [];
  const seen = new Set<string>();
  let nextImageIndex = startImageIndex;

  for (const id of assetIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const projectAsset = projectAssetsById.get(id);
    if (!projectAsset) continue;

    const picked = pickProjectAssetImage(
      projectAsset,
      projectAssetImageMap?.[id]
    );
    const image = isUsableProjectAssetImage(picked) ? picked : null;
    let imageIndex: number | null = null;
    let slot: StoryboardProjectAssetSlot | null = null;

    if (image) {
      imageIndex = nextImageIndex++;
      slot = {
        role: "project_asset",
        projectAssetId: projectAsset.id,
        projectAssetName: projectAsset.name,
        projectAssetKind: projectAsset.kind,
        image,
        imageIndex,
        roleLabel: formatProjectAssetKindLabel(projectAsset.kind),
      };
    }

    refs.push({
      projectAsset,
      image,
      imageIndex,
      slot,
    });
  }

  return refs;
}

/**
 * Resolve all Gemini reference slots for an entire episode storyboard,
 * including base portrait slots, shot-level portrait overrides, and project assets.
 */
export function resolveEpisodeGeminiRefs(
  storyboard: Pick<
    EpisodeStoryboard,
    | "characterIds"
    | "characterImageMap"
    | "characterStylingMap"
    | "projectAssetIds"
    | "projectAssetImageMap"
    | "shots"
  >,
  charactersById: ReadonlyMap<string, StoryboardCharacterLike>,
  projectCast?: readonly ProjectCastMember[],
  projectAssetsById?: ReadonlyMap<string, ProjectAssetLike>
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
    const overrides = getShotPortraitOverrides(shot);
    for (const charId of shot.characterIds) {
      const overrideImgId = overrides[charId];
      if (!overrideImgId) continue;
      const baseRef = refByCharId.get(charId);
      if (!baseRef) continue;
      if (baseRef.portraitImage?.id === overrideImgId) continue;

      const key = `${charId}::${overrideImgId}`;
      if (overrideSlotByKey.has(key)) continue;

      const img = (baseRef.character.images ?? []).find(
        (i) => i.id === overrideImgId && i.kind === "portrait"
      );
      if (!isUsableImage(img ?? null)) continue;

      const slot: StoryboardCharacterImageSlot = {
        role: "portrait",
        characterId: baseRef.character.id,
        characterName: baseRef.character.name,
        image: img!,
        imageIndex: nextImageIndex++,
        roleLabel: portraitSlotLabel(img!),
        isShotOverride: true,
      };
      allSlots.push(slot);
      overrideSlotByKey.set(key, slot);
    }
  }

  const allProjectAssetIds = collectStoryboardProjectAssetIds(storyboard);
  const projectAssetRefs = resolveStoryboardProjectAssetRefs(
    allProjectAssetIds,
    projectAssetsById,
    storyboard.projectAssetImageMap,
    nextImageIndex
  );
  const allProjectAssetSlots: StoryboardProjectAssetSlot[] = projectAssetRefs
    .map((r) => r.slot)
    .filter((s): s is StoryboardProjectAssetSlot => s !== null);

  const allImageSlots: StoryboardGeminiImageSlot[] = [
    ...allSlots,
    ...allProjectAssetSlots,
  ];

  return {
    refs,
    projectAssetRefs,
    allSlots,
    allProjectAssetSlots,
    allImageSlots,
    overrideSlotByKey,
  };
}

function formatCharacterDetail(ref: StoryboardCharacterRef): string {
  const { character, portraitImageIndex } = ref;
  const details: string[] = [];
  if (portraitImageIndex === null) {
    details.push("暂无参考图，请按文字设定绘制");
  }
  if (character.summary?.trim()) {
    details.push(`简介：${character.summary.trim()}`);
  }
  if (character.description?.trim()) {
    details.push(`设定：${character.description.trim()}`);
  }
  const suffix = details.length > 0 ? `（${details.join("；")}）` : "";

  if (portraitImageIndex !== null) {
    return `- 图 ${portraitImageIndex}：${character.name}${suffix}`;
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
  const header = hasAnyImage
    ? `${scopeLabel}（若附上的是一张角色参考合图，按图上标注的「图 N」编号对应；若附上的是多张独立原图，按附件顺序依次对应；请严格保持每个角色的五官、发型、体型与服装一致；参考图仅用于角色外观与穿搭，切勿复现参考图中的多视图拼图、版式、文字标注或色卡）：`
    : `${scopeLabel}（暂无参考图，请按以下文字设定保持角色形象一致）：`;
  const lines = refs.map(formatCharacterDetail);
  if (extraOverrideSlots && extraOverrideSlots.length > 0) {
    for (const slot of extraOverrideSlots) {
      lines.push(
        `- 图 ${slot.imageIndex}：${slot.characterName} 单镜定妆（${slot.roleLabel}，仅用于下文注明该图的分镜）`
      );
    }
  }
  return `${header}\n${lines.join("\n")}`;
}

function formatShotCharacterInline(
  shot: Pick<
    StoryboardShotPlan,
    "characterIds" | "characterPortraitOverrides" | "characterOutfitOverrides"
  >,
  refByCharId: ReadonlyMap<string, StoryboardCharacterRef>,
  overrideSlotByKey?: ReadonlyMap<string, StoryboardCharacterImageSlot>
): string[] {
  const overrides = getShotPortraitOverrides(shot);
  const labels: string[] = [];
  for (const id of shot.characterIds) {
    const ref = refByCharId.get(id);
    if (!ref) continue;

    const overrideId = overrides[id];
    const overrideSlot = overrideId
      ? overrideSlotByKey?.get(`${id}::${overrideId}`)
      : undefined;

    if (overrideSlot) {
      labels.push(
        `${ref.character.name}（图 ${overrideSlot.imageIndex}：${overrideSlot.roleLabel}）`
      );
      continue;
    }

    if (ref.imageIndex !== null) {
      labels.push(`${ref.character.name}（图 ${ref.imageIndex}）`);
    } else {
      labels.push(ref.character.name);
    }
  }
  return labels;
}

/**
 * Build a single-shot prompt text ready to paste into Gemini.
 * When `options.frameRole` is omitted and the shot has multiple keyframes (e.g. 首帧 + 中间帧 + 尾帧),
 * exports all keyframes in chronological order as independent 16:9 images.
 */
function formatProjectAssetDetail(ref: StoryboardProjectAssetRef): string {
  const { projectAsset, imageIndex } = ref;
  const kindLabel = formatProjectAssetKindLabel(projectAsset.kind);
  const details: string[] = [];
  if (imageIndex === null) {
    details.push("暂无参考图，请按文字设定保持一致");
  }
  if (projectAsset.description?.trim()) {
    details.push(projectAsset.description.trim());
  }
  const suffix = details.length > 0 ? `（${details.join("；")}）` : "";
  if (imageIndex !== null) {
    return `- 图 ${imageIndex}：【${kindLabel}】${projectAsset.name}${suffix}`;
  }
  return `- 【${kindLabel}】${projectAsset.name}${suffix}`;
}

function formatProjectAssetSection(
  refs: readonly StoryboardProjectAssetRef[],
  scopeLabel: string
): string | null {
  if (refs.length === 0) return null;
  const hasAnyImage = refs.some((r) => r.slot !== null);
  const header = hasAnyImage
    ? `${scopeLabel}（按「图 N」编号与附件/合图顺延对应；请严格保持场景空间布局、陈设风格、关键道具与视觉元素的外观、材质与配色一致；仅复用场景/道具造型本身，切勿复现纯白/中性设定图背景或文字标注）：`
    : `${scopeLabel}（暂无参考图，请按以下文字设定保持全片场景与道具一致）：`;
  const lines = refs.map(formatProjectAssetDetail);
  return `${header}\n${lines.join("\n")}`;
}

function formatShotProjectAssetInline(
  shot: Pick<StoryboardShotPlan, "projectAssetIds">,
  refByAssetId: ReadonlyMap<string, StoryboardProjectAssetRef>
): string[] {
  const labels: string[] = [];
  for (const id of shot.projectAssetIds ?? []) {
    const ref = refByAssetId.get(id);
    if (!ref) continue;
    if (ref.imageIndex !== null) {
      labels.push(`${ref.projectAsset.name}（图 ${ref.imageIndex}）`);
    } else {
      labels.push(ref.projectAsset.name);
    }
  }
  return labels;
}

export function buildGeminiShotCopy(
  shot: StoryboardShotPlan,
  charactersById: ReadonlyMap<string, StoryboardCharacterLike>,
  styleContext?: string,
  storyContext?: string,
  characterImageMap?: Readonly<Record<string, string>>,
  options?: Omit<ResolveStoryboardRefsOptions, "shotPortraitOverrides"> & {
    frameRole?: FrameAnchorRole;
    projectAssetsById?: ReadonlyMap<string, ProjectAssetLike>;
    projectAssetImageMap?: Readonly<Record<string, string>>;
    aspectRatio?: { width?: number | null; height?: number | null };
  }
): string {
  const ar = describeAspectRatio(
    options?.aspectRatio?.width,
    options?.aspectRatio?.height
  );
  const parts: string[] = [];
  const refs = resolveStoryboardCharacterRefs(
    shot.characterIds,
    charactersById,
    characterImageMap,
    {
      ...options,
      shotPortraitOverrides: getShotPortraitOverrides(shot),
    }
  );
  const charSlotCount = refs.reduce((sum, r) => sum + r.slots.length, 0);
  const projectAssetRefs = resolveStoryboardProjectAssetRefs(
    shot.projectAssetIds ?? [],
    options?.projectAssetsById,
    options?.projectAssetImageMap,
    charSlotCount + 1
  );
  const allKeyframes = resolveShotKeyframes(shot);
  const targetKeyframes = options?.frameRole
    ? allKeyframes.filter((kf) => kf.role === options.frameRole)
    : allKeyframes;
  const effectiveKeyframes =
    targetKeyframes.length > 0
      ? targetKeyframes
      : [{ role: "first" as const, prompt: shot.imagePrompt }];
  const hasRefImg =
    charSlotCount > 0 || projectAssetRefs.some((r) => r.slot !== null);
  const isMultiFrame = effectiveKeyframes.length > 1;
  const singleRoleLabel = formatFrameAnchorLabel(
    effectiveKeyframes[0].role,
    effectiveKeyframes[0].position
  );

  parts.push(
    [
      isMultiFrame
        ? `请根据以下分镜说明${hasRefImg ? "与随本消息附上的角色/场景/道具设定图" : ""}，按时间顺序逐张生成 ${effectiveKeyframes.length} 张独立的 ${ar.promptLabel}高清电影/动画成片截帧风格关键帧图（镜 ${shot.order}：${shot.title}）。`
        : `请根据以下分镜说明${hasRefImg ? "与随本消息附上的角色/场景/道具设定图" : ""}，生成 1 张独立的 ${ar.promptLabel}高清电影/动画成片截帧风格${singleRoleLabel}图（镜 ${shot.order}：${shot.title}）。`,
      `构图与画幅硬性要求：`,
      ...(isMultiFrame
        ? [
            `0. 同镜多帧锁机位与独立输出：这 ${effectiveKeyframes.length} 张图属于同一镜头的连续时间节点，必须严格锁定同一机位轴线、透视关系、场景背景布局、光影色调与角色发型服装，仅呈现动作、表情、道具状态与局部小位移/轻微推拉的自然演进，严禁换机位、反打或重绘背景布局；每张单独输出 1 张 ${ar.label} 满画幅图并在图前注明「镜 ${shot.order} 首帧 / 中间帧 / 尾帧」，严禁合并成多宫格或分屏图；`,
          ]
        : []),
      `1. 满画幅无边框（full-bleed edge-to-edge）：画面内容与背景必须完整顶满 ${ar.label} 四条边缘，严禁出现任何纸张留白、米白/纯白边距、水彩晕染花边、不规则羽化边缘、画框、暗角边框或绘本插画式装饰边；`,
      `2. 镜头感与视频衔接：按真实摄影机机位、镜头透视与浅景深层次成像，呈现自然抓拍的动作瞬间，为后续图生视频（i2v）的动作和运镜留出合理构图空间，避免正面呆板摆拍；`,
      `3. 参考图隔离与画面洁净：参考图仅用于提取角色五官/发型/穿搭以及场景/道具造型；若下文指定了「整体画风要求」，请严格以画风要求为准，严禁继承参考图的纸张底纹、水彩晕染边缘、留白背景或多视图版式；不要拼图，不要在画面中出现任何文字、标签、箭头、色卡、字幕、水印、对话框或分镜编号。`,
    ].join("\n")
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
  const assetSection = formatProjectAssetSection(
    projectAssetRefs,
    "本镜场景/道具/元素参考图对照"
  );
  if (assetSection) {
    parts.push(assetSection);
  }
  if (isMultiFrame) {
    const frameBlocks = effectiveKeyframes.map((kf) => {
      const roleLabel = formatFrameAnchorLabel(kf.role, kf.position);
      return `【镜 ${shot.order} ${roleLabel}：${shot.title}】\n${kf.prompt.trim()}`;
    });
    parts.push(
      `本镜关键帧列表（共 ${effectiveKeyframes.length} 张，请按顺序逐张独立出图）：\n\n${frameBlocks.join("\n\n")}`
    );
  } else {
    parts.push(
      `本镜画面描述（镜 ${shot.order} ${singleRoleLabel}：${shot.title}）：\n${effectiveKeyframes[0].prompt.trim()}`
    );
  }
  return parts.join("\n\n");
}

export type GeminiStoryboardCopyStage = "all" | "first_only" | "followup_only";

/**
 * Build a combined prompt containing full story context, character-to-image mapping,
 * and every i2v shot's keyframe descriptions (first / optional middle / optional last)
 * so Gemini generates one independent image per keyframe in strict chronological order.
 * Shots marked as `ref2va` are skipped because they use character reference images directly.
 */
export function buildGeminiStoryboardCopyAll(
  storyboard: EpisodeStoryboard,
  charactersById: ReadonlyMap<string, StoryboardCharacterLike>,
  styleContext?: string,
  projectCast?: readonly ProjectCastMember[],
  projectAssetsById?: ReadonlyMap<string, ProjectAssetLike>,
  aspectRatio?: { width?: number | null; height?: number | null },
  options?: { stage?: GeminiStoryboardCopyStage }
): string {
  const stage: GeminiStoryboardCopyStage = options?.stage ?? "all";
  const ar = describeAspectRatio(aspectRatio?.width, aspectRatio?.height);
  const i2vShots = storyboard.shots.filter(
    (shot) => (shot.mode ?? "i2v") !== "ref2va"
  );
  if (i2vShots.length === 0) return "";

  const parts: string[] = [];
  const shotCount = i2vShots.length;
  const skippedRef2va = storyboard.shots.length - shotCount;
  const {
    refs,
    projectAssetRefs,
    allSlots,
    allImageSlots,
    overrideSlotByKey,
  } = resolveEpisodeGeminiRefs(
    storyboard,
    charactersById,
    projectCast,
    projectAssetsById
  );
  const refByCharId = new Map(refs.map((r) => [r.character.id, r]));
  const refByAssetId = new Map(
    projectAssetRefs.map((r) => [r.projectAsset.id, r])
  );
  const hasAnyImage = allImageSlots.length > 0;
  const extraOverrideSlots = allSlots.filter((s) => s.isShotOverride);

  const shotFrames = i2vShots.map((shot, idx) => {
    const prevShot = idx > 0 ? i2vShots[idx - 1] : null;
    const prevKeyframes = prevShot ? resolveShotKeyframes(prevShot) : [];
    const prevHasLast = prevKeyframes.some((k) => k.role === "last");
    const inheritsPrevFrame =
      Boolean(shot.continueFromPrev) && prevShot !== null;
    const rawKeyframes = resolveShotKeyframes(shot);
    const baseKeyframes = inheritsPrevFrame
      ? rawKeyframes.filter((k) => k.role !== "first")
      : rawKeyframes;
    const keyframes =
      stage === "first_only"
        ? baseKeyframes.filter((k) => k.role === "first")
        : stage === "followup_only"
          ? baseKeyframes.filter((k) => k.role !== "first")
          : baseKeyframes;
    return {
      shot,
      keyframes,
      inheritsPrevFrame,
      prevOrder: prevShot?.order ?? null,
      prevAnchorLabel: prevHasLast ? "尾帧" : "首帧",
    };
  });
  const totalImages = shotFrames.reduce((sum, s) => sum + s.keyframes.length, 0);
  if (totalImages === 0 && stage !== "all") return "";
  const hasMultiFrameShot = shotFrames.some((s) => s.keyframes.length > 1);

  if (stage === "first_only") {
    parts.push(
      [
        `【阶段 1：全部独立首帧】请根据以下分镜脚本${hasAnyImage ? "与随本消息附上的角色/场景/道具设定图" : ""}，按镜号顺序逐张生成 ${totalImages} 张独立的 ${ar.promptLabel}高清电影/动画成片截帧风格首帧图（已自动跳过接力长镜复用首帧${skippedRef2va > 0 ? `及 ${skippedRef2va} 个 ref2va 镜头` : ""}）。`,
        `生成要求：`,
        `1. 每镜独立输出 1 张满画幅首帧图（共 ${totalImages} 张），严禁合并成多宫格或分屏拼图；`,
        `2. 每张图前请注明对应的镜号与标题（例如「镜 1 首帧：xxx」），方便逐镜核对回填；`,
        `3. 满画幅无边框（full-bleed edge-to-edge）：画面内容与背景必须完整顶满 ${ar.label} 四条边缘，严禁纸张留白、边距、花边、画框或装饰边；`,
        `4. 镜头感与视频衔接：按真实摄影机机位、透视与景深层次成像，呈现自然抓拍的动作瞬间，为后续图生视频与阶段 2 中/尾帧演进留出构图空间；`,
        `5. 参考图隔离与画面洁净：参考图仅用于提取角色五官/发型/穿搭与场景/道具造型，画面中不要出现任何文字、标签、箭头、色卡、字幕、水印或分镜编号；`,
        `6. 全片保持统一的画风、光影色调、场景连贯性与角色外貌/服装一致。`,
      ].join("\n")
    );
  } else if (stage === "followup_only") {
    parts.push(
      [
        `【阶段 2：中/尾帧锁首帧局部演进】请基于各镜已生成的首帧图（或接力前段尾帧/首帧）与角色定妆照，按顺序逐张生成以下 ${totalImages} 张独立的 ${ar.promptLabel}高清电影/动画成片截帧风格中间帧/尾帧图（默认仅附带同镜首帧 + 角色定妆照即可，勿以场景设定图重绘背景布局）。`,
        `生成要求：`,
        `1. 严格锁机位与底图：每张中/尾帧必须严格锁定对应首帧（或接力前段锚点帧）的同一机位轴线、透视关系、场景背景布局与光影色调，严禁重绘背景、换机位或反打，仅做人物动作、表情、道具状态与局部小位移/轻微推拉的自然演进；`,
        `2. 每个关键帧单独输出 1 张满画幅图（共 ${totalImages} 张），绝对不要合并成多宫格或分屏拼图；`,
        `3. 每张图前请注明对应的镜号、帧位与标题（例如「镜 2 中间帧 50%：xxx」「镜 2 尾帧：xxx」），方便逐张核对回填；`,
        `4. 满画幅无边框（full-bleed edge-to-edge）：画面完整顶满 ${ar.label} 四条边缘，画面中不要出现任何文字、标签、箭头、色卡、字幕、水印或分镜编号；`,
        `5. 保持角色五官、发型与服装与同镜首帧及角色定妆照严格一致。`,
      ].join("\n")
    );
  } else {
    parts.push(
      [
        hasMultiFrameShot
          ? `请根据以下完整分镜脚本${hasAnyImage ? "与随本消息附上的角色/场景/道具设定图" : ""}，按镜号与镜内时间顺序逐张生成 ${totalImages} 张独立的 ${ar.promptLabel}高清电影/动画成片截帧风格关键帧图（共 ${shotCount} 镜${skippedRef2va > 0 ? `，已自动跳过 ${skippedRef2va} 个 ref2va 角色参考镜头` : ""}）。`
          : `请根据以下完整分镜脚本${hasAnyImage ? "与随本消息附上的角色/场景/道具设定图" : ""}，按镜号顺序逐张生成 ${totalImages} 张独立的 ${ar.promptLabel}高清电影/动画成片截帧风格首帧图${skippedRef2va > 0 ? `（已自动跳过 ${skippedRef2va} 个 ref2va 角色参考镜头）` : ""}。`,
        `生成要求：`,
        `1. 每个关键帧单独输出 1 张满画幅图（共 ${totalImages} 张），绝对不要合并成多宫格或分屏拼图；`,
        hasMultiFrameShot
          ? `2. 每张图前请注明对应的镜号、帧位与标题（例如「镜 1 首帧：xxx」「镜 2 中间帧 50%：xxx」「镜 2 尾帧：xxx」），方便逐张核对回填；`
          : `2. 每张图前请注明对应的镜号与标题（例如「镜 1：xxx」），方便逐镜核对保存；`,
        `3. 满画幅无边框（full-bleed edge-to-edge）：每张图的场景与背景必须完整顶满 ${ar.label} 四条边缘，严禁出现任何纸张留白、米白/纯白边距、水彩晕染花边、不规则羽化边缘、画框、暗角边框或绘本插画式装饰边；`,
        `4. 镜头感与视频衔接：按真实摄影机机位、透视与景深层次成像，呈现自然抓拍的动作瞬间，为后续图生视频（i2v）的动作和运镜留出构图呼吸空间，避免正面呆板摆拍；`,
        `5. 参考图隔离与画面洁净：参考图仅用于提取角色五官/发型/穿搭以及场景/道具造型；若下文指定了「整体画风要求」，请严格以画风要求为准，严禁继承参考图的纸张底纹、水彩晕染边缘、留白背景、多视图版式、文字标注或色卡；画面中不要出现任何文字、标签、箭头、色卡、字幕、水印、对话框或分镜编号；`,
        hasMultiFrameShot
          ? `6. 全片保持统一的画风、光影色调、场景连贯性与角色外貌/服装一致；同一镜头包含多张关键帧（首帧 / 中间帧 / 尾帧）时，必须严格锁定同一机位轴线、透视关系与背景布局，严禁换机位或重绘背景，仅呈现人物动作、表情、道具状态与局部小位移的自然演进。`
          : `6. 全片保持统一的画风、光影色调、场景连贯性与角色外貌/服装一致。`,
      ].join("\n")
    );
  }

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

  const effectiveAssetRefs =
    stage === "followup_only"
      ? projectAssetRefs.filter((r) => r.projectAsset.kind !== "scene")
      : projectAssetRefs;
  const assetSection = formatProjectAssetSection(
    effectiveAssetRefs,
    stage === "followup_only"
      ? "本集道具/元素参考图对照（阶段 2 默认不附带场景设定图，直接锁定同镜首帧背景布局）"
      : "本集场景/道具/元素参考图对照"
  );
  if (assetSection) {
    parts.push(assetSection);
  }

  const shotBlocks: string[] = [];
  for (const {
    shot,
    keyframes,
    inheritsPrevFrame,
    prevOrder,
    prevAnchorLabel,
  } of shotFrames) {
    const charLabels = formatShotCharacterInline(
      shot,
      refByCharId,
      overrideSlotByKey
    );
    const assetLabels =
      stage === "followup_only"
        ? formatShotProjectAssetInline(
            {
              projectAssetIds: (shot.projectAssetIds ?? []).filter(
                (id) => refByAssetId.get(id)?.projectAsset.kind !== "scene"
              ),
            },
            refByAssetId
          )
        : formatShotProjectAssetInline(shot, refByAssetId);
    const shotHasMulti = keyframes.length > 1 || inheritsPrevFrame;
    if (stage === "all" && inheritsPrevFrame && keyframes.length === 0) {
      shotBlocks.push(
        `【镜 ${shot.order}：${shot.title}】建议时长 ${shot.durationSec}s · 接力长镜（直接复用镜 ${prevOrder} 成片尾帧作为本镜首帧，无需重复出图）`
      );
      continue;
    }
    for (const kf of keyframes) {
      const roleLabel = formatFrameAnchorLabel(kf.role, kf.position);
      const titleTag =
        shotHasMulti || kf.role !== "first" || stage === "first_only"
          ? `【镜 ${shot.order} ${roleLabel}：${shot.title}】`
          : `【镜 ${shot.order}：${shot.title}】`;
      const anchorHint =
        stage === "followup_only"
          ? inheritsPrevFrame
            ? `基于镜 ${prevOrder} ${prevAnchorLabel}局部微调：严格锁定同一机位轴线、透视与背景布局，仅变化人物动作/表情/道具状态（附带镜 ${prevOrder} ${prevAnchorLabel} + 角色定妆照，勿附带场景图）`
            : `基于镜 ${shot.order} 首帧局部微调：严格锁定同一机位轴线、透视与背景布局，仅变化人物动作/表情/道具状态（附带本镜首帧 + 角色定妆照，勿附带场景图）`
          : inheritsPrevFrame
            ? `接力长镜（首帧复用镜 ${prevOrder} 成片尾帧，仅出本帧）`
            : null;
      const header = [
        titleTag,
        `建议时长 ${shot.durationSec}s`,
        anchorHint,
        charLabels.length > 0 ? `出场：${charLabels.join("、")}` : null,
        assetLabels.length > 0 ? `素材：${assetLabels.join("、")}` : null,
      ]
        .filter(Boolean)
        .join(" · ");
      shotBlocks.push(`${header}\n${kf.prompt.trim()}`);
    }
  }

  parts.push(
    stage === "first_only"
      ? `阶段 1 首帧列表（共 ${totalImages} 张独立首帧，请按顺序逐张出图）：\n\n${shotBlocks.join("\n\n")}`
      : stage === "followup_only"
        ? `阶段 2 中/尾帧列表（共 ${totalImages} 张，请严格锁首帧逐张独立出图）：\n\n${shotBlocks.join("\n\n")}`
        : hasMultiFrameShot
          ? `分镜关键帧列表（共 ${shotCount} 镜、${totalImages} 张关键帧图，请严格按以下顺序逐张独立出图）：\n\n${shotBlocks.join("\n\n")}`
          : `分镜画面列表（共 ${totalImages} 镜需要首帧图，请按顺序逐镜出图）：\n\n${shotBlocks.join("\n\n")}`
  );
  return parts.join("\n\n");
}

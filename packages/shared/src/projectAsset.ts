import { describeAspectRatio } from "./aspectRatio";
import {
  PROJECT_ASSET_KIND_LABELS,
  type ProjectAsset,
  type ProjectAssetImage,
  type ProjectAssetKind,
} from "./schemas";

export type ProjectAssetLike = Pick<
  ProjectAsset,
  "id" | "kind" | "name" | "description" | "imagePrompt"
> & {
  images?: ProjectAssetImage[];
};

/**
 * Pick the active reference image for a project asset:
 * explicit selection -> default image -> first image.
 */
export function pickProjectAssetImage(
  asset: Pick<ProjectAssetLike, "images">,
  selectedImageId?: string | null
): ProjectAssetImage | null {
  const images = asset.images ?? [];
  if (images.length === 0) return null;
  if (selectedImageId) {
    const explicit = images.find((img) => img.id === selectedImageId);
    if (explicit) return explicit;
  }
  return images.find((img) => img.isDefault) ?? images[0] ?? null;
}

export function formatProjectAssetKindLabel(kind: ProjectAssetKind): string {
  return PROJECT_ASSET_KIND_LABELS[kind] ?? "素材";
}

function buildAssetFramingGuideline(
  kind: ProjectAssetKind,
  promptLabel: string
): string {
  if (kind === "scene") {
    return `${promptLabel}满画幅纯净空镜场景设定图（严格无人物、无人影、无任何人体部位、无文字水印，清晰交代空间结构、关键陈设与光线氛围）`;
  }
  if (kind === "prop") {
    return `${promptLabel}高清独立道具静物设定图（道具单独摆放或居中特写，清晰展示主体外观、材质质感与细节特征，简洁柔和中性背景或干净桌面，严格无人物、无人手握持、无任何人体部位、无文字标注）`;
  }
  return `${promptLabel}高清独立视觉元素设定图（清晰展示该元素的造型、配色与核心特征，简洁背景，严格无人物、无人手、无任何人体部位，无多余标签与水印）`;
}

function formatSingleAssetBlock(
  asset: ProjectAssetLike,
  promptLabel: string,
  index?: number
): string {
  const kindLabel = formatProjectAssetKindLabel(asset.kind);
  const titlePrefix =
    index !== undefined
      ? `【素材 ${index}｜${kindLabel}：${asset.name}】`
      : `【${kindLabel}：${asset.name}】`;
  const lines = [titlePrefix];
  if (asset.description.trim()) {
    lines.push(`设定说明：${asset.description.trim()}`);
  }
  const promptBody = asset.imagePrompt.trim() || asset.description.trim() || asset.name;
  lines.push(`出图描述：${promptBody}`);
  lines.push(`构图要求：${buildAssetFramingGuideline(asset.kind, promptLabel)}`);
  return lines.join("\n");
}

/**
 * Build a Gemini prompt for generating a single project asset reference image.
 */
export function buildGeminiSingleProjectAssetPrompt(
  asset: ProjectAssetLike,
  styleContext?: string,
  worldContext?: string,
  aspectRatio?: { width?: number | null; height?: number | null }
): string {
  const ar = describeAspectRatio(aspectRatio?.width, aspectRatio?.height);
  const kindLabel = formatProjectAssetKindLabel(asset.kind);
  const parts: string[] = [
    [
      `请根据以下项目基础素材设定，生成 1 张独立的 ${ar.promptLabel}高清${kindLabel}设定参考图（${asset.name}），用于后续分镜关键帧的视觉一致性锚定。`,
      `生成要求：`,
      `1. 独立输出 1 张 ${ar.label} 满画幅高清图，不要拼图或分屏；`,
      `2. 画面中严禁出现任何人物、人影、手部或任何人体局部（禁止手持、佩戴、背景路人），严禁出现无关标签、箭头、色卡或水印；`,
      `3. 严格遵循整体画风与色彩基调，保证后续用于分镜关键帧参考时风格高度统一；下方的「整体画风要求」与「项目世界观参考」仅用于统一时代背景、材质与光影氛围，务必忽略其中涉及的任何角色人物、剧情动作以及皮肤/发丝等人体描述。`,
    ].join("\n"),
  ];
  if (styleContext?.trim()) {
    parts.push(`整体画风要求（仅参考质感与光影，忽略任何人体/皮肤/发丝描述）：${styleContext.trim()}`);
  }
  if (worldContext?.trim()) {
    parts.push(`项目世界观参考（仅参考视觉基调，严禁画出任何人物或剧情动作）：\n${worldContext.trim()}`);
  }
  parts.push(formatSingleAssetBlock(asset, ar.promptLabel));
  return parts.join("\n\n");
}

/**
 * Build a combined Gemini prompt for batch-generating reference images for multiple project assets
 * in strict display order (so the browser extension can map and upload them back 1-to-1).
 */
export function buildGeminiProjectAssetsBatchPrompt(
  assets: readonly ProjectAssetLike[],
  styleContext?: string,
  worldContext?: string,
  aspectRatio?: { width?: number | null; height?: number | null }
): string {
  if (assets.length === 0) return "";
  if (assets.length === 1) {
    return buildGeminiSingleProjectAssetPrompt(
      assets[0],
      styleContext,
      worldContext,
      aspectRatio
    );
  }

  const ar = describeAspectRatio(aspectRatio?.width, aspectRatio?.height);
  const parts: string[] = [
    [
      `请根据以下项目基础素材设定列表，严格按编号顺序逐张生成 ${assets.length} 张独立的 ${ar.promptLabel}高清设定参考图，用于后续剧集分镜关键帧的视觉一致性锚定。`,
      `生成要求：`,
      `1. 每个素材单独输出 1 张 ${ar.label} 满画幅高清图（共 ${assets.length} 张），绝对不要合并成多宫格或分屏拼图；`,
      `2. 每张图前请注明对应编号与名称（例如「素材 1：客厅」「素材 2：复古手机」），方便按顺序一键回传；`,
      `3. 场景类输出严格无人物的纯净空镜；道具/元素类输出独立静物设定图；所有图片均严禁出现任何人物、人影、手部或任何人体局部（禁止手持、佩戴、背景路人），严禁出现无关标签、箭头、色卡、水印或多余边框；`,
      `4. 全部素材保持完全一致的画风、渲染质感与光影色彩语言；下方的「整体画风要求」与「项目世界观参考」仅作视觉基调参考，务必忽略其中涉及的任何角色人物、剧情动作以及皮肤/发丝等人体描述。`,
    ].join("\n"),
  ];
  if (styleContext?.trim()) {
    parts.push(`整体画风要求（仅参考质感与光影，忽略任何人体/皮肤/发丝描述）：${styleContext.trim()}`);
  }
  if (worldContext?.trim()) {
    parts.push(`项目世界观参考（仅参考视觉基调，严禁画出任何人物或剧情动作）：\n${worldContext.trim()}`);
  }

  const blocks = assets.map((asset, idx) =>
    formatSingleAssetBlock(asset, ar.promptLabel, idx + 1)
  );
  parts.push(
    `基础素材列表（共 ${assets.length} 张，请按顺序逐张独立出图）：\n\n${blocks.join("\n\n")}`
  );
  return parts.join("\n\n");
}

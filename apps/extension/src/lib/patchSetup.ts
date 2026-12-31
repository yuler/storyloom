import { describeAspectRatio } from "@storyloom/shared";
import type {
  EpisodeKeyframeSlot,
  ProjectAssetKind,
  ReferenceImageCandidate,
  StoryloomCharacter,
  StoryloomCharacterImage,
  StoryloomEpisodeDetail,
  StoryloomProject,
  StoryloomProjectAsset,
} from "./types.ts";
import { resolveApiAssetUrl } from "./patchData.ts";

export {
  buildShotContinuityInstruction,
  buildShotContinuityMap,
  type SceneContinuityRelation,
  type ShotContinuityContext,
} from "./patchContinuity.ts";

export const SETUP_REFS_SOFT_LIMIT = 10;

const ASSET_KIND_LABELS: Record<string, string> = {
  scene: "场景",
  prop: "道具",
  element: "元素",
};

const CHAR_IMAGE_KIND_LABELS: Record<string, string> = {
  portrait: "定妆照",
  avatar: "头像",
  real: "真实照",
};

export interface EpisodeSetupCandidate extends ReferenceImageCandidate {
  entityId: string;
  entityName: string;
  assetKind?: ProjectAssetKind;
  description?: string;
}

export type EpisodeSetupStepKind = "character" | "project_asset" | "rules_only";

export interface EpisodeSetupStep {
  /** 1-based step index across all steps */
  stepNumber: number;
  /** Total number of steps */
  totalSteps: number;
  /** Category of references included in this step */
  kind: EpisodeSetupStepKind;
  /** 1-based chunk index within the same category */
  partIndex: number;
  /** Total chunks for this category */
  partTotal: number;
  /** Compact label for step pills (e.g. "角色" / "素材 1/2") */
  shortLabel: string;
  /** Descriptive title for prompt & button (e.g. "角色设定" / "场景/道具素材（第 1/2 批）") */
  title: string;
  /** Stable signature for step completion persistence & edit invalidation */
  signature: string;
  /** 1-based starting figure index within this category */
  figureStartIndex: number;
  /** Reference images sent in this step */
  refs: EpisodeSetupCandidate[];
}

function dedupeStrings(items: Iterable<string>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function pickPrimaryCharacterImage(
  character: StoryloomCharacter,
  preferredImageId?: string | null,
): StoryloomCharacterImage | undefined {
  const images = character.images ?? [];
  if (images.length === 0) return undefined;
  if (preferredImageId) {
    const exact = images.find((img) => img.id === preferredImageId);
    if (exact) return exact;
  }
  const portraits = images.filter((img) => img.kind === "portrait");
  const defaultPortrait = portraits.find((img) => img.isDefault);
  if (defaultPortrait) return defaultPortrait;
  if (portraits[0]) return portraits[0];
  const avatars = images.filter((img) => img.kind === "avatar");
  if (avatars[0]) return avatars[0];
  return images[0];
}

/**
 * Resolves all episode-level setup reference images (primary portrait for every
 * referenced character + default image for every referenced scene/prop/element).
 */
export function resolveEpisodeSetupCandidates(params: {
  episode: StoryloomEpisodeDetail | null;
  slots: readonly EpisodeKeyframeSlot[];
  characters: readonly StoryloomCharacter[];
  projectAssets: readonly StoryloomProjectAsset[];
  project?: StoryloomProject | null;
  apiUrl: string;
}): EpisodeSetupCandidate[] {
  const { episode, slots, characters, projectAssets, project, apiUrl } = params;
  if (!episode) return [];

  const charById = new Map(characters.map((c) => [c.id, c]));
  const pasById = new Map(projectAssets.map((a) => [a.id, a]));
  const castPortraitMap = new Map(
    (project?.cast ?? []).map((c) => [c.characterId, c.portraitImageId]),
  );

  const charIds = dedupeStrings([
    ...(episode.storyboard?.characterIds ?? []),
    ...slots.flatMap((s) => s.characterIds),
  ]);
  const pasIds = dedupeStrings([
    ...(episode.storyboard?.projectAssetIds ?? []),
    ...slots.flatMap((s) => s.projectAssetIds),
  ]);

  const candidates: EpisodeSetupCandidate[] = [];

  for (const charId of charIds) {
    const ch = charById.get(charId);
    if (!ch || !ch.images || ch.images.length === 0) continue;
    const primary = pickPrimaryCharacterImage(ch, castPortraitMap.get(charId));
    if (!primary) continue;
    const url = resolveApiAssetUrl(apiUrl, primary.assetUrl, primary.assetId);
    if (!url) continue;
    const kindLabel = CHAR_IMAGE_KIND_LABELS[primary.kind] ?? primary.kind;
    const descParts = [ch.summary?.trim(), ch.description?.trim()].filter(
      (v): v is string => Boolean(v),
    );
    candidates.push({
      id: `setup:char:${ch.id}:${primary.id}`,
      kind: "character",
      entityId: ch.id,
      entityName: ch.name,
      label: `角色·${ch.name}`,
      sublabel: primary.label?.trim() || kindLabel,
      description: descParts.join("；") || undefined,
      assetUrl: url,
      defaultSelected: true,
      characterId: ch.id,
    });
  }

  for (const pasId of pasIds) {
    const pas = pasById.get(pasId);
    const images = pas?.images ?? [];
    if (!pas || images.length === 0) continue;
    const chosen = images.find((i) => i.isDefault) ?? images[0]!;
    const url = resolveApiAssetUrl(apiUrl, chosen.assetUrl, undefined);
    if (!url) continue;
    const kindLabel = ASSET_KIND_LABELS[pas.kind] ?? "素材";
    candidates.push({
      id: `setup:pas:${pas.id}:${chosen.id}`,
      kind: "project_asset",
      entityId: pas.id,
      entityName: pas.name,
      assetKind: pas.kind,
      label: `${kindLabel}·${pas.name}`,
      sublabel: kindLabel,
      description: pas.description?.trim() || undefined,
      assetUrl: url,
      defaultSelected: true,
    });
  }

  return candidates;
}

function chunkArray<T>(items: readonly T[], size: number): T[][] {
  if (items.length === 0) return [];
  const step = Math.max(1, Math.floor(size));
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += step) {
    chunks.push(items.slice(i, i + step));
  }
  return chunks;
}

/**
 * Splits selected episode setup references into ordered steps:
 * characters first, then project assets (scene/prop/element).
 * Any category exceeding `maxPerStep` (default 10) is split into sequential chunks.
 */
export function buildEpisodeSetupSteps(
  selectedRefs: readonly EpisodeSetupCandidate[],
  maxPerStep = SETUP_REFS_SOFT_LIMIT,
): EpisodeSetupStep[] {
  const charRefs = selectedRefs.filter((r) => r.kind === "character");
  const assetRefs = selectedRefs.filter((r) => r.kind === "project_asset");
  const charChunks = chunkArray(charRefs, maxPerStep);
  const assetChunks = chunkArray(assetRefs, maxPerStep);

  if (charChunks.length === 0 && assetChunks.length === 0) {
    return [
      {
        stepNumber: 1,
        totalSteps: 1,
        kind: "rules_only",
        partIndex: 1,
        partTotal: 1,
        shortLabel: "规则",
        title: "纯文字分镜规则",
        signature: "rules_only",
        figureStartIndex: 1,
        refs: [],
      },
    ];
  }

  const raw: Omit<EpisodeSetupStep, "stepNumber" | "totalSteps">[] = [];

  charChunks.forEach((refs, idx) => {
    const partIndex = idx + 1;
    const partTotal = charChunks.length;
    raw.push({
      kind: "character",
      partIndex,
      partTotal,
      shortLabel: partTotal > 1 ? `角色 ${partIndex}/${partTotal}` : "角色",
      title:
        partTotal > 1
          ? `角色设定（第 ${partIndex}/${partTotal} 批）`
          : "角色设定",
      signature: `character:${refs.map((r) => r.id).join(",")}`,
      figureStartIndex: idx * maxPerStep + 1,
      refs,
    });
  });

  assetChunks.forEach((refs, idx) => {
    const partIndex = idx + 1;
    const partTotal = assetChunks.length;
    raw.push({
      kind: "project_asset",
      partIndex,
      partTotal,
      shortLabel: partTotal > 1 ? `素材 ${partIndex}/${partTotal}` : "素材",
      title:
        partTotal > 1
          ? `场景/道具素材（第 ${partIndex}/${partTotal} 批）`
          : "场景/道具素材",
      signature: `project_asset:${refs.map((r) => r.id).join(",")}`,
      figureStartIndex: idx * maxPerStep + 1,
      refs,
    });
  });

  const totalSteps = raw.length;
  return raw.map((item, idx) => ({
    ...item,
    stepNumber: idx + 1,
    totalSteps,
  }));
}

function appendSetupCaptions(
  lines: string[],
  refs: readonly EpisodeSetupCandidate[],
  prefix: string,
  figureStartIndex: number,
  isMultiStep: boolean,
): void {
  if (refs.length === 0) return;
  lines.push(
    isMultiStep
      ? "【附件图注（按本轮上传顺序一一对应）】"
      : "【附件图注（按上传顺序一一对应）】",
  );
  refs.forEach((ref, idx) => {
    const figNum = figureStartIndex + idx;
    const roundHint = figureStartIndex > 1 ? `（本轮第 ${idx + 1} 张）` : "";
    const tag = ref.sublabel ? `（${ref.sublabel}）` : "";
    const detail = ref.description ? ` — ${ref.description}` : "";
    lines.push(`- ${prefix}${figNum}${roundHint}：${ref.label}${tag}${detail}`);
  });
  lines.push("");
}

/**
 * Builds the setup prompt for a specific step in a (possibly multi-step) episode setup.
 * - Step 1 includes project/episode title, aspect ratio, style & story context, and its captions.
 * - Middle steps include continuation header + captions.
 * - Final step includes its captions + full storyboard generation rules + "ready for Shot 1" instruction.
 */
export function buildEpisodeSetupStepPrompt(params: {
  project?: StoryloomProject | null;
  episode: StoryloomEpisodeDetail | null;
  step: EpisodeSetupStep;
  totalShots: number;
}): string {
  const { project, episode, step, totalShots } = params;
  const lines: string[] = [];

  const title = episode?.name?.trim() || "本集分镜";
  const width = episode?.defaults?.width ?? project?.defaults?.width;
  const height = episode?.defaults?.height ?? project?.defaults?.height;
  const ar = describeAspectRatio(width, height);
  const isFirst = step.stepNumber === 1;
  const isLast = step.stepNumber === step.totalSteps;
  const isMultiStep = step.totalSteps > 1;

  if (isFirst && !isMultiStep) {
    lines.push(
      `接下来我们要开始制作《${title}》的逐镜关键帧画面（共 ${Math.max(1, totalShots)} 镜，目标画幅 ${ar.ratio} ${ar.orientation}）。请先仔细记住以下全部角色设定、场景/道具素材与出图规则：`,
    );
  } else if (isFirst) {
    lines.push(
      `接下来我们要开始制作《${title}》的逐镜关键帧画面（共 ${Math.max(1, totalShots)} 镜，目标画幅 ${ar.ratio} ${ar.orientation}）。由于设定参考图较多，我将分 ${step.totalSteps} 步发送给你。这是【第 ${step.stepNumber}/${step.totalSteps} 步：${step.title}】，请先仔细记住以下画风背景与本批参考图：`,
    );
  } else if (isLast) {
    lines.push(
      `继续《${title}》的开场设定，这是【第 ${step.stepNumber}/${step.totalSteps} 步（最后一步）：${step.title}】。请继续记住以下参考图，并严格遵守下方的全片分镜生成规则：`,
    );
  } else {
    lines.push(
      `继续《${title}》的开场设定，这是【第 ${step.stepNumber}/${step.totalSteps} 步：${step.title}】。请继续记住以下参考图：`,
    );
  }
  lines.push("");

  if (isFirst) {
    const styleParts = [
      project?.stylePrefix?.trim(),
      project?.styleSuffix?.trim(),
      episode?.storyboard?.styleHint?.trim(),
    ].filter((v): v is string => Boolean(v));
    const story = episode?.storyboard?.story?.trim();

    if (styleParts.length > 0 || story) {
      lines.push("【画风与故事背景】");
      if (styleParts.length > 0) {
        lines.push(`- 统一画风：${styleParts.join("，")}`);
      }
      if (story) {
        lines.push(`- 故事概要：${story}`);
      }
      lines.push("");
    }
  }

  if (step.refs.length > 0) {
    const prefix = step.kind === "character" ? "角色图" : "素材图";
    appendSetupCaptions(lines, step.refs, prefix, step.figureStartIndex, isMultiStep);
  }

  if (isLast) {
    lines.push("【分镜生成规则（全片严格遵守）】");
    lines.push(
      "1. 角色一致性：严格保持每个角色的五官、发型、体型与服装与对应参考图一致；仅复用角色外观，切勿复现设定图中的多视图拼图、纯白背景、文字标注或色卡。",
    );
    lines.push(
      "2. 场景与元素锁定：同一场景内连续镜头切换时，必须严格保持环境中的所有固定元素（如桌子、椅子、窗户、墙面、陈设位置、空间布局与光线色调等）完全一致、不得改动。",
    );
    lines.push(
      `3. 画面规范：每镜生成 1 张独立完整的 ${ar.ratio} ${ar.orientation}满画幅无边框单帧画面，不要拼图、不要加字幕或水印。`,
    );
    lines.push(
      isMultiStep
        ? `4. 逐镜节奏：以上全部 ${step.totalSteps} 步角色与素材设定已发送完毕，本轮只需记住以上设定与规则，**先不要生成任何图片**，回复「收到，已记住全部角色与场景设定，请发送第 1 镜」即可。随后我会按镜号逐镜发送画面描述。`
        : "4. 逐镜节奏：本轮只需记住以上设定与图注，**先不要生成任何图片**，回复「收到，已记住全部角色与场景设定，请发送第 1 镜」即可。随后我会按镜号逐镜发送画面描述。",
    );
  } else {
    lines.push("【本轮指令】");
    lines.push(
      `本轮仅发送第 ${step.stepNumber}/${step.totalSteps} 步设定，后续还有第 ${step.stepNumber + 1}/${step.totalSteps} 步设定图待发送。**本轮先不要生成任何图片**，回复「收到，已记住第 ${step.stepNumber}/${step.totalSteps} 步设定，请继续发送下一批」即可。`,
    );
  }

  return lines.join("\n").trim();
}

/**
 * Builds a single-turn setup prompt for backward compatibility when all refs are sent together.
 */
export function buildEpisodeSetupPrompt(params: {
  project?: StoryloomProject | null;
  episode: StoryloomEpisodeDetail | null;
  selectedRefs: readonly EpisodeSetupCandidate[];
  totalShots: number;
}): string {
  const { project, episode, selectedRefs, totalShots } = params;
  const charRefs = selectedRefs.filter((r) => r.kind === "character");
  const assetRefs = selectedRefs.filter((r) => r.kind === "project_asset");
  const lines: string[] = [];

  const title = episode?.name?.trim() || "本集分镜";
  const width = episode?.defaults?.width ?? project?.defaults?.width;
  const height = episode?.defaults?.height ?? project?.defaults?.height;
  const ar = describeAspectRatio(width, height);

  lines.push(
    `接下来我们要开始制作《${title}》的逐镜关键帧画面（共 ${Math.max(1, totalShots)} 镜，目标画幅 ${ar.ratio} ${ar.orientation}）。请先仔细记住以下全部角色设定、场景/道具素材与出图规则：`,
  );
  lines.push("");

  if (selectedRefs.length > 0) {
    lines.push("【附件图注（按上传顺序一一对应）】");
    let charIdx = 0;
    let assetIdx = 0;
    for (const ref of selectedRefs) {
      const prefix =
        ref.kind === "character"
          ? `角色图${++charIdx}`
          : `素材图${++assetIdx}`;
      const tag = ref.sublabel ? `（${ref.sublabel}）` : "";
      const detail = ref.description ? ` — ${ref.description}` : "";
      lines.push(`- ${prefix}：${ref.label}${tag}${detail}`);
    }
    lines.push("");
  }

  const styleParts = [
    project?.stylePrefix?.trim(),
    project?.styleSuffix?.trim(),
    episode?.storyboard?.styleHint?.trim(),
  ].filter((v): v is string => Boolean(v));
  const story = episode?.storyboard?.story?.trim();

  if (styleParts.length > 0 || story) {
    lines.push("【画风与故事背景】");
    if (styleParts.length > 0) {
      lines.push(`- 统一画风：${styleParts.join("，")}`);
    }
    if (story) {
      lines.push(`- 故事概要：${story}`);
    }
    lines.push("");
  }

  lines.push("【分镜生成规则（全片严格遵守）】");
  lines.push(
    "1. 角色一致性：严格保持每个角色的五官、发型、体型与服装与对应参考图一致；仅复用角色外观，切勿复现设定图中的多视图拼图、纯白背景、文字标注或色卡。",
  );
  lines.push(
    "2. 场景与元素锁定：同一场景内连续镜头切换时，必须严格保持环境中的所有固定元素（如桌子、椅子、窗户、墙面、陈设位置、空间布局与光线色调等）完全一致、不得改动。",
  );
  lines.push(
    `3. 画面规范：每镜生成 1 张独立完整的 ${ar.ratio} ${ar.orientation}满画幅无边框单帧画面，不要拼图、不要加字幕或水印。`,
  );
  lines.push(
    "4. 逐镜节奏：本轮只需记住以上设定与图注，**先不要生成任何图片**，回复「收到，已记住全部角色与场景设定，请发送第 1 镜」即可。随后我会按镜号逐镜发送画面描述。",
  );

  return lines.join("\n").trim();
}

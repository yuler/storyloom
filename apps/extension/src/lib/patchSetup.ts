import { describeAspectRatio } from "@storyloom/shared";
import type {
  EpisodeKeyframeSlot,
  FrameAnchorRole,
  ProjectAssetKind,
  ReferenceImageCandidate,
  StoryloomCharacter,
  StoryloomCharacterImage,
  StoryloomEpisodeDetail,
  StoryloomProject,
  StoryloomProjectAsset,
} from "./types.ts";
import { resolveApiAssetUrl } from "./patchData.ts";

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

export type SceneContinuityRelation = "same_scene" | "scene_change" | "unknown";

export interface ShotContinuityContext {
  /** 1-based shot index among distinct shots in the episode */
  shotNumber: number;
  /** Total number of distinct shots in the episode */
  totalShots: number;
  /** True when this shot has multiple frames (e.g. first + middle/last) */
  isMultiFrameShot: boolean;
  frameRole: FrameAnchorRole;
  framePosition?: number;
  prevShotNumber?: number;
  sceneRelation: SceneContinuityRelation;
  /** Current shot's scene asset labels (with optional开场图N index when available) */
  sceneLabels: string[];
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

/**
 * Builds the Step 1 setup prompt that feeds all character portraits, scene/prop
 * assets, image captions (图注), style/story context, and storyboard generation
 * rules into Gemini BEFORE generating shots one by one.
 */
export function buildEpisodeSetupPrompt(params: {
  project?: StoryloomProject | null;
  episode: StoryloomEpisodeDetail | null;
  selectedRefs: readonly EpisodeSetupCandidate[];
  totalShots: number;
}): string {
  const { project, episode, selectedRefs, totalShots } = params;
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
    selectedRefs.forEach((ref, idx) => {
      const tag = ref.sublabel ? `（${ref.sublabel}）` : "";
      const detail = ref.description ? ` — ${ref.description}` : "";
      lines.push(`- 图${idx + 1}：${ref.label}${tag}${detail}`);
    });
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

/**
 * Computes shot-number and scene-continuity context for every slot in the episode.
 */
export function buildShotContinuityMap(params: {
  slots: readonly EpisodeKeyframeSlot[];
  projectAssets: readonly StoryloomProjectAsset[];
  setupRefs?: readonly EpisodeSetupCandidate[];
}): Map<string, ShotContinuityContext> {
  const { slots, projectAssets, setupRefs = [] } = params;
  const result = new Map<string, ShotContinuityContext>();
  if (slots.length === 0) return result;

  const pasById = new Map(projectAssets.map((a) => [a.id, a]));
  const setupIndexByEntityId = new Map<string, number>();
  setupRefs.forEach((ref, idx) => {
    if (ref.kind === "project_asset" && !setupIndexByEntityId.has(ref.entityId)) {
      setupIndexByEntityId.set(ref.entityId, idx + 1);
    }
  });

  // Group slots by distinct shotGroupKey in appearance order
  const groupOrder: string[] = [];
  const groupSlots = new Map<string, EpisodeKeyframeSlot[]>();
  for (const slot of slots) {
    let arr = groupSlots.get(slot.shotGroupKey);
    if (!arr) {
      arr = [];
      groupSlots.set(slot.shotGroupKey, arr);
      groupOrder.push(slot.shotGroupKey);
    }
    arr.push(slot);
  }

  const totalShots = groupOrder.length;

  const getSceneIds = (groupKey: string): string[] => {
    const arr = groupSlots.get(groupKey) ?? [];
    const allIds = dedupeStrings(arr.flatMap((s) => s.projectAssetIds));
    return allIds.filter((id) => {
      const pas = pasById.get(id);
      return !pas || pas.kind === "scene";
    });
  };

  const formatSceneLabels = (sceneIds: readonly string[]): string[] => {
    return sceneIds.map((id) => {
      const pas = pasById.get(id);
      const name = pas?.name?.trim() || id;
      const figIdx = setupIndexByEntityId.get(id);
      return figIdx ? `${name}（开场图${figIdx}）` : name;
    });
  };

  let prevSceneIds: string[] = [];

  groupOrder.forEach((groupKey, idx) => {
    const shotNumber = idx + 1;
    const prevShotNumber = idx > 0 ? idx : undefined;
    const arr = groupSlots.get(groupKey) ?? [];
    const isMultiFrameShot = arr.length > 1;
    const currentSceneIds = getSceneIds(groupKey);
    const sceneLabels = formatSceneLabels(currentSceneIds);

    let sceneRelation: SceneContinuityRelation = "unknown";
    if (idx > 0 && currentSceneIds.length > 0 && prevSceneIds.length > 0) {
      const prevSet = new Set(prevSceneIds);
      const sharesScene = currentSceneIds.some((id) => prevSet.has(id));
      sceneRelation = sharesScene ? "same_scene" : "scene_change";
    }

    for (const slot of arr) {
      const role: FrameAnchorRole = slot.frameRole ?? "first";
      result.set(slot.key, {
        shotNumber,
        totalShots,
        isMultiFrameShot,
        frameRole: role,
        ...(role === "middle" ? { framePosition: slot.framePosition ?? 50 } : {}),
        prevShotNumber,
        sceneRelation,
        sceneLabels,
      });
    }

    prevSceneIds = currentSceneIds;
  });

  return result;
}

function formatFrameRoleShort(
  role: FrameAnchorRole,
  position?: number,
): string {
  if (role === "first") return "首帧";
  if (role === "last") return "尾帧";
  const pos =
    typeof position === "number" && Number.isFinite(position)
      ? Math.max(1, Math.min(99, Math.round(position)))
      : 50;
  return `中间帧 ${pos}%`;
}

/**
 * Formats the shot number & scene-element continuity header for a Step 2 prompt.
 */
export function buildShotContinuityInstruction(
  ctx: ShotContinuityContext,
  options?: { hasFirstFrameRef?: boolean },
): string {
  const {
    shotNumber,
    totalShots,
    isMultiFrameShot,
    frameRole,
    framePosition,
    prevShotNumber,
    sceneRelation,
    sceneLabels,
  } = ctx;

  if (frameRole === "middle" || frameRole === "last") {
    const roleLabel = formatFrameRoleShort(frameRole, framePosition);
    if (options?.hasFirstFrameRef) {
      return `【第 ${shotNumber} 镜（共 ${totalShots} 镜）· ${roleLabel}】`;
    }
    return `【第 ${shotNumber} 镜（共 ${totalShots} 镜）· ${roleLabel}】请严格承接刚才生成的第 ${shotNumber} 镜首帧，锁定同一机位轴线、透视关系以及画面中的所有场景元素（桌子、椅子、窗户、墙面、摆设位置与光线等）不得有任何改动，仅演进人物姿态、表情与道具状态。`;
  }

  const frameSuffix = isMultiFrameShot ? " · 首帧" : "";
  const header = `【这是第 ${shotNumber} 镜（共 ${totalShots} 镜）${frameSuffix}】`;

  if (shotNumber === 1) {
    const sceneHint =
      sceneLabels.length > 0
        ? `当前场景为「${sceneLabels.join("、")}」，请按开场设定图确立本场景的空间布局、家具陈设与光线作为后续镜头的视觉基准。`
        : "请确立本场景的空间布局、家具陈设（桌子、椅子、窗户等）与光线作为后续镜头的视觉基准。";
    return `${header}${sceneHint}`;
  }

  if (sceneRelation === "same_scene") {
    const sceneDesc =
      sceneLabels.length > 0 ? `（${sceneLabels.join("、")}）` : "";
    return `${header}本镜与第 ${prevShotNumber} 镜处于同一场景${sceneDesc}，请严格承接上一镜，确保画面中的所有场景固定元素（桌子、椅子、窗户、墙面、摆设位置、空间布局与光线色调等）完全一致、不得改动。`;
  }

  if (sceneRelation === "scene_change") {
    const sceneDesc = sceneLabels.join("、");
    return `${header}本镜切换至新场景「${sceneDesc}」，请按开场设定中对应场景参考图的布局与风格绘制，并保持该场景内所有元素稳定一致。`;
  }

  return `${header}若本镜与上一镜处于同一空间，请严格保持上一镜中的桌子、椅子、窗户、摆设位置与光线布局等所有场景元素完全一致、不得改动；若剧情切换了新地点，则按本镜描述绘制。`;
}

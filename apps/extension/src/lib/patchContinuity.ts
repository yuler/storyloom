import type {
  EpisodeKeyframeSlot,
  FrameAnchorRole,
  StoryloomProjectAsset,
} from "./types.ts";
import type { EpisodeSetupCandidate } from "./patchSetup.ts";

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
  /** Current shot's scene asset labels (with optional开场素材图N index when available) */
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
  let assetFigIdx = 0;
  for (const ref of setupRefs) {
    if (ref.kind === "project_asset") {
      assetFigIdx += 1;
      if (!setupIndexByEntityId.has(ref.entityId)) {
        setupIndexByEntityId.set(ref.entityId, assetFigIdx);
      }
    }
  }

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
      return figIdx ? `${name}（开场素材图${figIdx}）` : name;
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

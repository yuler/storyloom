import type {
  EpisodeFillStrategy,
  EpisodeShotOption,
  ExtractedImage,
  FrameAnchorRole,
  ProjectAssetKind,
  StoryloomEpisodeDetail,
  StoryloomProjectAsset,
} from "./types.ts";

const PROJECT_ASSET_KIND_LABELS: Record<ProjectAssetKind, string> = {
  scene: "场景",
  prop: "道具",
  element: "元素",
};

export function extractProjectAssetOptions(
  assets: readonly StoryloomProjectAsset[],
): EpisodeShotOption[] {
  return assets.map((asset, idx) => {
    const kindLabel = PROJECT_ASSET_KIND_LABELS[asset.kind] ?? "素材";
    return {
      key: `pas:${asset.id}`,
      order: idx + 1,
      label: `[${kindLabel}] ${asset.name}`,
      projectAssetId: asset.id,
      hasImage: (asset.images?.length ?? 0) > 0,
    };
  });
}

export const CANVAS_ONLY_KEY = "__canvas__";

export const CHARACTER_FIXED_IMAGE_COUNT = 5;
export const CHARACTER_REAL_IMAGE_COUNT = 3;
export const CHARACTER_FULL_IMAGE_COUNT = 8;

export function isValidCharacterSelectionCount(count: number): boolean {
  return (
    count === CHARACTER_FIXED_IMAGE_COUNT ||
    count === CHARACTER_FULL_IMAGE_COUNT
  );
}

export function defaultCharacterSelectionCount(totalCount: number): number {
  return totalCount >= CHARACTER_FULL_IMAGE_COUNT
    ? CHARACTER_FULL_IMAGE_COUNT
    : CHARACTER_FIXED_IMAGE_COUNT;
}

export type CharacterSlotRole = "real" | "avatar" | "portrait" | "overflow";

export const CHARACTER_SLOT_LABELS: Record<CharacterSlotRole, string> = {
  real: "真实照",
  avatar: "头像",
  portrait: "定妆照",
  overflow: "超出",
};

const ROLE_ORDER: Record<FrameAnchorRole, number> = {
  first: 0,
  middle: 1,
  last: 2,
};

function readEdgeRole(data?: Record<string, unknown>): FrameAnchorRole {
  const raw = data?.frameRole;
  return raw === "first" || raw === "middle" || raw === "last" ? raw : "first";
}

function formatRoleLabel(role: FrameAnchorRole, position?: number): string {
  if (role === "first") return "首帧";
  if (role === "last") return "尾帧";
  const pos =
    typeof position === "number" && Number.isFinite(position)
      ? Math.max(1, Math.min(99, Math.round(position)))
      : 50;
  return `中间帧 ${pos}%`;
}

/**
 * Extracts ordered shot/keyframe targets for an episode from its storyboard and/or synced shots,
 * detecting whether each keyframe slot already has an image.
 * Multi-keyframe shots expand in strict chronological order (first -> middle -> last) matching
 * Gemini prompt export order.
 */
export function extractEpisodeShotOptions(
  episode: StoryloomEpisodeDetail,
): EpisodeShotOption[] {
  const nodes = episode.canvas?.nodes ?? [];
  const edges = episode.canvas?.edges ?? [];

  const imageNodeIds = new Set(
    nodes
      .filter(
        (n) =>
          n.type === "image" &&
          ((typeof n.data?.assetId === "string" && n.data.assetId.trim() !== "") ||
            (typeof n.data?.assetUrl === "string" && n.data.assetUrl.trim() !== "")),
      )
      .map((n) => n.id),
  );
  const canvasShotRoles = new Map<string, Set<FrameAnchorRole>>();
  for (const node of nodes) {
    if (node.type !== "shot") continue;
    const shotId = typeof node.data?.shotId === "string" ? node.data.shotId : "";
    if (!shotId) continue;
    for (const e of edges) {
      if (e.target !== node.id || !imageNodeIds.has(e.source)) continue;
      let roles = canvasShotRoles.get(shotId);
      if (!roles) {
        roles = new Set<FrameAnchorRole>();
        canvasShotRoles.set(shotId, roles);
      }
      roles.add(readEdgeRole(e.data));
    }
  }

  const options: EpisodeShotOption[] = [];
  const coveredShotIds = new Set<string>();

  const sbShots = [...(episode.storyboard?.shots ?? [])].sort(
    (a, b) => a.order - b.order,
  );
  for (const s of sbShots) {
    if (s.syncedShotId) {
      coveredShotIds.add(s.syncedShotId);
    }
    if (s.mode === "ref2va") continue;
    const seq = String(s.order).padStart(2, "0");
    const shortTitle = s.title?.trim();
    const baseLabel = shortTitle ? `镜头 ${seq} · ${shortTitle}` : `镜头 ${seq}`;
    const boundRoles = s.syncedShotId ? canvasShotRoles.get(s.syncedShotId) : undefined;
    const keyframes =
      s.keyframes && s.keyframes.length > 0
        ? [...s.keyframes].sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role])
        : [{ role: "first" as const, assetId: s.imageAssetId ?? null }];

    const isMulti = keyframes.length > 1;
    for (const kf of keyframes) {
      const roleLabel = formatRoleLabel(kf.role, kf.position);
      const key = kf.role === "first" ? `sb:${s.id}` : `sb:${s.id}::${kf.role}`;
      options.push({
        key,
        order: s.order,
        label: isMulti ? `${baseLabel}（${roleLabel}）` : baseLabel,
        storyboardShotId: s.id,
        shotId: s.syncedShotId ?? undefined,
        frameRole: kf.role,
        ...(kf.role === "middle" ? { framePosition: kf.position ?? 50 } : {}),
        hasImage: Boolean(
          kf.assetId ||
            (kf.role === "first" && s.imageAssetId) ||
            boundRoles?.has(kf.role),
        ),
      });
    }
  }

  const orderedShots = [...(episode.shots ?? [])].sort(
    (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0),
  );
  let nextOrder = options.length + 1;
  for (const shot of orderedShots) {
    if (coveredShotIds.has(shot.id)) continue;
    if (shot.mode === "ref2va") continue;
    const seq = String(nextOrder).padStart(2, "0");
    const baseLabel = shot.name?.trim() || `镜头 ${seq}`;
    const boundRoles = canvasShotRoles.get(shot.id);
    const keyframes =
      shot.keyframePrompts && shot.keyframePrompts.length > 0
        ? [...shot.keyframePrompts].sort(
            (a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role],
          )
        : [{ role: "first" as const }];

    const isMulti = keyframes.length > 1;
    for (const kf of keyframes) {
      const roleLabel = formatRoleLabel(kf.role, kf.position);
      const key =
        kf.role === "first" ? `sht:${shot.id}` : `sht:${shot.id}::${kf.role}`;
      options.push({
        key,
        order: nextOrder,
        label: isMulti ? `${baseLabel}（${roleLabel}）` : baseLabel,
        shotId: shot.id,
        frameRole: kf.role,
        ...(kf.role === "middle" ? { framePosition: kf.position ?? 50 } : {}),
        hasImage: Boolean(boundRoles?.has(kf.role)),
      });
    }
    nextOrder += 1;
  }

  return options;
}

/**
 * Computes the effective shot/canvas assignment for every scanned image.
 * Checked images without a manual override are auto-filled sequentially according
 * to `strategy`, overflowing to `CANVAS_ONLY_KEY`.
 */
export function computeEpisodeAssignments(params: {
  images: ExtractedImage[];
  selectedIndices: ReadonlySet<number>;
  shots: EpisodeShotOption[];
  strategy: EpisodeFillStrategy;
  startShotKey?: string;
  overrides: ReadonlyMap<number, string>;
}): Map<number, string> {
  const { images, selectedIndices, shots, strategy, startShotKey, overrides } = params;
  const validKeys = new Set(shots.map((s) => s.key));

  // Build candidate pool in order
  let candidates: EpisodeShotOption[];
  if (strategy === "overwrite_from") {
    const startIdx = startShotKey
      ? Math.max(0, shots.findIndex((s) => s.key === startShotKey))
      : 0;
    candidates = shots.slice(startIdx);
  } else {
    candidates = shots.filter((s) => !s.hasImage);
  }

  // Reserve shots explicitly chosen by manual overrides on selected images
  const reserved = new Set<string>();
  for (const img of images) {
    if (!selectedIndices.has(img.index)) continue;
    const ov = overrides.get(img.index);
    if (ov && ov !== CANVAS_ONLY_KEY && validKeys.has(ov)) {
      reserved.add(ov);
    }
  }

  const available = candidates.filter((s) => !reserved.has(s.key));
  let cursor = 0;

  const result = new Map<number, string>();
  for (const img of images) {
    const ov = overrides.get(img.index);
    if (ov && (ov === CANVAS_ONLY_KEY || validKeys.has(ov))) {
      result.set(img.index, ov);
      continue;
    }

    if (!selectedIndices.has(img.index)) {
      result.set(img.index, CANVAS_ONLY_KEY);
      continue;
    }

    const nextShot = available[cursor];
    if (nextShot) {
      cursor += 1;
      result.set(img.index, nextShot.key);
    } else {
      result.set(img.index, CANVAS_ONLY_KEY);
    }
  }

  return result;
}

/**
 * Assigns character roles to selected images in DOM order:
 * - When <= 5 images selected (5-image mode): 1st -> avatar, 2nd..5th -> portrait.
 * - When > 5 images selected (8-image mode): 1st..3rd -> real, 4th -> avatar, 5th..8th -> portrait, 9th+ -> overflow.
 * Unselected images are omitted from the map.
 */
export function computeCharacterAssignments(params: {
  images: readonly ExtractedImage[];
  selectedIndices: ReadonlySet<number>;
}): Map<number, CharacterSlotRole> {
  const orderedSelected = params.images.filter((img) =>
    params.selectedIndices.has(img.index),
  );
  const withRealPhotos = orderedSelected.length > CHARACTER_FIXED_IMAGE_COUNT;

  const result = new Map<number, CharacterSlotRole>();
  orderedSelected.forEach((img, i) => {
    const slot = i + 1;
    if (withRealPhotos) {
      if (slot <= CHARACTER_REAL_IMAGE_COUNT) {
        result.set(img.index, "real");
      } else if (slot === CHARACTER_REAL_IMAGE_COUNT + 1) {
        result.set(img.index, "avatar");
      } else if (slot <= CHARACTER_FULL_IMAGE_COUNT) {
        result.set(img.index, "portrait");
      } else {
        result.set(img.index, "overflow");
      }
    } else if (slot === 1) {
      result.set(img.index, "avatar");
    } else {
      result.set(img.index, "portrait");
    }
  });
  return result;
}

import type {
  EpisodeFillStrategy,
  EpisodeShotOption,
  ExtractedImage,
  StoryloomEpisodeDetail,
} from "./types.ts";

export const CANVAS_ONLY_KEY = "__canvas__";

export const CHARACTER_FIXED_IMAGE_COUNT = 5;

export type CharacterSlotRole = "avatar" | "portrait" | "overflow";

export const CHARACTER_SLOT_LABELS: Record<CharacterSlotRole, string> = {
  avatar: "头像",
  portrait: "定妆照",
  overflow: "超出",
};

/**
 * Extracts ordered shot targets for an episode from its storyboard and/or synced shots,
 * detecting whether each shot already has a keyframe image.
 */
export function extractEpisodeShotOptions(
  episode: StoryloomEpisodeDetail,
): EpisodeShotOption[] {
  const nodes = episode.canvas?.nodes ?? [];
  const edges = episode.canvas?.edges ?? [];

  const imageNodeIds = new Set(
    nodes.filter((n) => n.type === "image").map((n) => n.id),
  );
  const canvasShotHasImage = new Set<string>();
  for (const node of nodes) {
    if (node.type !== "shot") continue;
    const shotId = typeof node.data?.shotId === "string" ? node.data.shotId : "";
    if (!shotId) continue;
    const hasIncoming = edges.some(
      (e) => e.target === node.id && imageNodeIds.has(e.source),
    );
    if (hasIncoming) {
      canvasShotHasImage.add(shotId);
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
    const seq = String(s.order).padStart(2, "0");
    const shortTitle = s.title?.trim();
    const label = shortTitle
      ? `镜头 ${seq} · ${shortTitle}`
      : `镜头 ${seq}`;
    options.push({
      key: `sb:${s.id}`,
      order: s.order,
      label,
      storyboardShotId: s.id,
      shotId: s.syncedShotId ?? undefined,
      hasImage: Boolean(
        s.imageAssetId || (s.syncedShotId && canvasShotHasImage.has(s.syncedShotId)),
      ),
    });
  }

  const orderedShots = [...(episode.shots ?? [])].sort(
    (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0),
  );
  let nextOrder = options.length + 1;
  for (const shot of orderedShots) {
    if (coveredShotIds.has(shot.id)) continue;
    const seq = String(nextOrder).padStart(2, "0");
    options.push({
      key: `sht:${shot.id}`,
      order: nextOrder,
      label: shot.name?.trim() || `镜头 ${seq}`,
      shotId: shot.id,
      hasImage: canvasShotHasImage.has(shot.id),
    });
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
 * Assigns fixed character roles to selected images in DOM order:
 * 1st selected -> avatar, 2nd..5th selected -> portrait, 6th+ selected -> overflow.
 * Unselected images are omitted from the map.
 */
export function computeCharacterAssignments(params: {
  images: readonly ExtractedImage[];
  selectedIndices: ReadonlySet<number>;
}): Map<number, CharacterSlotRole> {
  const result = new Map<number, CharacterSlotRole>();
  let slot = 0;
  for (const img of params.images) {
    if (!params.selectedIndices.has(img.index)) continue;
    slot += 1;
    if (slot === 1) {
      result.set(img.index, "avatar");
    } else if (slot <= CHARACTER_FIXED_IMAGE_COUNT) {
      result.set(img.index, "portrait");
    } else {
      result.set(img.index, "overflow");
    }
  }
  return result;
}

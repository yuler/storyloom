import { CANVAS_ONLY_KEY } from "./mapping.ts";
import type { CharacterImageKind, EpisodeShotOption, TargetMode } from "./types.ts";

export type AssignmentTone = "shot" | "overwrite" | "canvas";

export const COMPACT_CHARACTER_KIND_LABELS: Record<CharacterImageKind, string> = {
  portrait: "定妆照",
  avatar: "头像",
  real: "真实照",
};

/**
 * Toggles an item in `selected`, or applies a contiguous range toggle when
 * `shiftKey` is held and a valid `anchorIndex` exists.
 */
export function toggleSelectionWithRange(params: {
  orderedIndices: readonly number[];
  selected: ReadonlySet<number>;
  targetIndex: number;
  anchorIndex: number | null;
  shiftKey: boolean;
}): Set<number> {
  const { orderedIndices, selected, targetIndex, anchorIndex, shiftKey } = params;
  const next = new Set(selected);
  const shouldSelect = !selected.has(targetIndex);

  if (shiftKey && anchorIndex !== null) {
    const startPos = orderedIndices.indexOf(anchorIndex);
    const endPos = orderedIndices.indexOf(targetIndex);
    if (startPos !== -1 && endPos !== -1) {
      const [lo, hi] = startPos <= endPos ? [startPos, endPos] : [endPos, startPos];
      for (let i = lo; i <= hi; i += 1) {
        const idx = orderedIndices[i]!;
        if (shouldSelect) {
          next.add(idx);
        } else {
          next.delete(idx);
        }
      }
      return next;
    }
  }

  if (shouldSelect) {
    next.add(targetIndex);
  } else {
    next.delete(targetIndex);
  }
  return next;
}

export function invertSelection(
  orderedIndices: readonly number[],
  selected: ReadonlySet<number>,
): Set<number> {
  const next = new Set<number>();
  for (const idx of orderedIndices) {
    if (!selected.has(idx)) {
      next.add(idx);
    }
  }
  return next;
}

export function getAssignmentTone(params: {
  mode: TargetMode;
  value: string;
  shots: readonly EpisodeShotOption[];
}): AssignmentTone {
  if (params.mode === "character") {
    return "shot";
  }
  if (!params.value || params.value === CANVAS_ONLY_KEY) {
    return "canvas";
  }
  const shot = params.shots.find((s) => s.key === params.value);
  return shot?.hasImage ? "overwrite" : "shot";
}

export function buildThumbTargetOptions(params: {
  mode: TargetMode;
  shots: readonly EpisodeShotOption[];
}): Array<{ value: string; label: string }> {
  if (params.mode === "character") {
    return (["avatar", "portrait", "real"] as const).map((kind) => ({
      value: kind,
      label: COMPACT_CHARACTER_KIND_LABELS[kind],
    }));
  }

  return [
    ...params.shots.map((shot) => {
      const seq = String(shot.order).padStart(2, "0");
      return {
        value: shot.key,
        label: shot.hasImage ? `镜 ${seq} · 覆盖` : `镜 ${seq}`,
      };
    }),
    { value: CANVAS_ONLY_KEY, label: "仅画布" },
  ];
}

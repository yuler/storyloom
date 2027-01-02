import {
  clampMiddleFramePosition,
  formatFrameAnchorLabel,
  type FrameAnchorRole,
  type ShotKeyframePrompt,
  type StoryboardShotKeyframe,
  type StoryboardShotPlan,
} from "./schemas";

const ROLE_ORDER: Record<FrameAnchorRole, number> = {
  first: 0,
  middle: 1,
  last: 2,
};

export function compareFrameAnchorRoles(
  a: { role: FrameAnchorRole; position?: number },
  b: { role: FrameAnchorRole; position?: number }
): number {
  const diff = ROLE_ORDER[a.role] - ROLE_ORDER[b.role];
  if (diff !== 0) return diff;
  return (a.position ?? 50) - (b.position ?? 50);
}

/**
 * Normalize a shot's keyframe prompt list into chronological order:
 * - `ref2va`: always empty []
 * - `i2v` / `t2v`: required `first` + optional single `middle` (1..99%) + optional `last`
 */
export function normalizeShotKeyframePrompts(args: {
  imagePrompt?: string;
  keyframePrompts?: readonly ShotKeyframePrompt[] | null;
  mode?: string;
}): ShotKeyframePrompt[] {
  if (args.mode === "ref2va") return [];

  const byRole = new Map<FrameAnchorRole, ShotKeyframePrompt>();
  for (const raw of args.keyframePrompts ?? []) {
    if (!raw || (raw.role !== "first" && raw.role !== "middle" && raw.role !== "last")) {
      continue;
    }
    if (byRole.has(raw.role)) continue;
    const prompt = (raw.prompt ?? "").trim();
    if (raw.role === "middle") {
      byRole.set("middle", {
        role: "middle",
        position: clampMiddleFramePosition(raw.position, 50),
        prompt,
      });
    } else {
      byRole.set(raw.role, { role: raw.role, prompt });
    }
  }

  const fallbackFirst = (args.imagePrompt ?? "").trim();
  const firstEntry = byRole.get("first");
  const firstPrompt = firstEntry !== undefined ? firstEntry.prompt : fallbackFirst;

  const out: ShotKeyframePrompt[] = [{ role: "first", prompt: firstPrompt }];
  const middle = byRole.get("middle");
  if (middle) out.push(middle);
  const last = byRole.get("last");
  if (last) out.push(last);
  return out;
}

/**
 * Extract the `first` frame prompt from a normalized or raw keyframe list.
 */
export function getFirstKeyframePrompt(
  keyframes: readonly ShotKeyframePrompt[] | null | undefined,
  fallback = ""
): string {
  const first = keyframes?.find((k) => k.role === "first");
  return first ? first.prompt : fallback;
}

/**
 * Resolve ordered StoryboardShotKeyframe[] for a shot plan (backwards-compatible
 * with legacy single-frame plans that only have imagePrompt/imageAssetId).
 */
export function resolveShotKeyframes(
  shot: Pick<
    StoryboardShotPlan,
    "mode" | "imagePrompt" | "imageAssetId" | "imageAssetUrl" | "keyframes"
  >
): StoryboardShotKeyframe[] {
  if ((shot.mode ?? "i2v") === "ref2va") return [];

  if (shot.keyframes && shot.keyframes.length > 0) {
    const byRole = new Map<FrameAnchorRole, StoryboardShotKeyframe>();
    for (const kf of shot.keyframes) {
      if (byRole.has(kf.role)) continue;
      if (kf.role === "middle") {
        byRole.set("middle", {
          ...kf,
          position: clampMiddleFramePosition(kf.position, 50),
          prompt: kf.prompt ?? "",
        });
      } else {
        byRole.set(kf.role, {
          ...kf,
          position: undefined,
          prompt: kf.prompt ?? "",
        });
      }
    }
    if (!byRole.has("first")) {
      byRole.set("first", {
        role: "first",
        prompt: shot.imagePrompt ?? "",
        assetId: shot.imageAssetId ?? null,
        assetUrl: shot.imageAssetUrl ?? null,
      });
    }
    return Array.from(byRole.values()).sort(compareFrameAnchorRoles);
  }

  return [
    {
      role: "first",
      prompt: shot.imagePrompt ?? "",
      assetId: shot.imageAssetId ?? null,
      assetUrl: shot.imageAssetUrl ?? null,
    },
  ];
}

export interface FlattenedKeyframeSlot {
  /** Stable slot key: `${shot.id}::${keyframe.role}` */
  key: string;
  shot: StoryboardShotPlan;
  keyframe: StoryboardShotKeyframe;
  /** Short role label: 首帧 / 中间帧 50% / 尾帧 */
  roleLabel: string;
  /** Full display label: 镜 2 尾帧：标题 */
  label: string;
}

/**
 * Flatten all i2v shots' keyframes in strict chronological order matching
 * Gemini prompt output order (shot order -> first -> middle -> last).
 */
export function flattenStoryboardKeyframeSlots(
  shots: readonly StoryboardShotPlan[]
): FlattenedKeyframeSlot[] {
  const out: FlattenedKeyframeSlot[] = [];
  const sorted = [...shots].sort((a, b) => a.order - b.order);
  for (let i = 0; i < sorted.length; i++) {
    const shot = sorted[i]!;
    if ((shot.mode ?? "i2v") === "ref2va") continue;
    const prevShot = i > 0 ? sorted[i - 1] : undefined;
    const skipInheritedFirst =
      Boolean(shot.continueFromPrev) &&
      Boolean(prevShot) &&
      (prevShot!.mode ?? "i2v") !== "ref2va";
    const keyframes = resolveShotKeyframes(shot);
    for (const keyframe of keyframes) {
      if (skipInheritedFirst && keyframe.role === "first") continue;
      const roleLabel = formatFrameAnchorLabel(keyframe.role, keyframe.position);
      const title = shot.title.trim();
      out.push({
        key: `${shot.id}::${keyframe.role}`,
        shot,
        keyframe,
        roleLabel,
        label: title
          ? `镜 ${shot.order} ${roleLabel}：${title}`
          : `镜 ${shot.order} ${roleLabel}`,
      });
    }
  }
  return out;
}
